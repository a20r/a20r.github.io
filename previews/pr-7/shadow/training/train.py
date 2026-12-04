"""Trains the hand classifier on crops written by umbra-dataset.

Usage: python3 train.py --data DIR [--data DIR ...] --out CKPT.pt [--widths 8,16,32,64,96] [--pools 1,1,1,1,0] [--epochs 14]
Model selection and temperature scaling use the validation files (val_*.u8) only.
"""
import argparse
import math
import time

import numpy as np
import torch
import torch.nn.functional as F

import data as D
from model import HandNet


def load(dirs, split):
    xs, ms = [], []
    for d in dirs:
        x, m = D.load("%s/%s_*.u8" % (d, split), labelled_only=True)
        xs.append(x)
        ms.append(m)
    return np.concatenate(xs), np.concatenate(ms)


def weights(m, real_boost):
    """Per-crop loss weights: real hands count more, and both classes carry the same total weight."""
    y = m[:, D.LABEL]
    w = np.ones(len(m), np.float32)
    w[(y == 1) & np.isin(m[:, D.SOURCE], (3, 4))] = real_boost
    w[y == 1] *= w[y == 0].sum() / w[y == 1].sum()
    return w / w.mean()


def augment(x, gen):
    """Deployment-like variation on a batch of crops (N x 1 x 48 x 48, 1 = shadow)."""
    n = x.shape[0]
    # Quarter turns and mirrors are exact: the pipeline does not normalise rotation.
    k = int(torch.randint(0, 4, (1,), generator=gen))
    x = torch.rot90(x, k, (2, 3))
    if torch.rand(1, generator=gen) < 0.5:
        x = x.flip(3)
    # Small rotation, scale and shift, as a different threshold or box would give.
    ang = (torch.rand(n, generator=gen) - 0.5) * 2 * math.radians(10)
    scale = 1 + (torch.rand(n, generator=gen) - 0.5) * 0.16
    shift = (torch.rand(n, 2, generator=gen) - 0.5) * 2 * (2.5 / 24)
    cos, sin = torch.cos(ang) * scale, torch.sin(ang) * scale
    theta = torch.stack([torch.stack([cos, -sin, shift[:, 0]], 1), torch.stack([sin, cos, shift[:, 1]], 1)], 1)
    grid = F.affine_grid(theta, x.shape, align_corners=False)
    x = F.grid_sample(x, grid, mode="bilinear", padding_mode="zeros", align_corners=False)
    # Edge erosion and dilation: a threshold shift thins or fattens the silhouette.
    r = torch.rand(n, 1, 1, 1, generator=gen)
    a = torch.rand(n, 1, 1, 1, generator=gen)
    dil = F.max_pool2d(x, 3, 1, 1)
    ero = -F.max_pool2d(-x, 3, 1, 1)
    x = torch.where(r < 0.15, x + a * (dil - x), x)
    x = torch.where((r >= 0.15) & (r < 0.30), x + a * (ero - x), x)
    # Slight blur.
    r = torch.rand(n, 1, 1, 1, generator=gen)
    x = torch.where(r < 0.2, F.avg_pool2d(x, 3, 1, 1, count_include_pad=True) * 0.6 + x * 0.4, x)
    # A straight cut from one side, as the rim clips a shadow.
    r = torch.rand(n, generator=gen)
    depth = torch.rand(n, generator=gen) * 0.14
    ramp = torch.linspace(0, 1, x.shape[3]).view(1, 1, 1, -1)
    cut = (ramp >= depth.view(n, 1, 1, 1)).float()
    x = torch.where((r < 0.08).view(n, 1, 1, 1), x * cut, x)
    # Pixel noise.
    x = x + 0.03 * torch.randn(x.shape, generator=gen) * (torch.rand(n, 1, 1, 1, generator=gen) < 0.5)
    return x.clamp(0, 1)


@torch.no_grad()
def logits(model, x, batch=2048):
    model.eval()
    out = []
    for i in range(0, len(x), batch):
        xb = torch.from_numpy(x[i:i + batch]).float().div(255).unsqueeze(1)
        out.append(model(xb))
    return torch.cat(out).numpy() if out else np.zeros(0, np.float32)


def report(z, m, tag):
    y = m[:, D.LABEL]
    p = z > 0
    w = weights(m, 1.0)
    loss = float((w * np.logaddexp(0, np.where(y == 1, -z, z))).mean())
    parts = []
    for s, name in D.SOURCES.items():
        for lab, what in ((1, "recall"), (0, "fpr")):
            sel = (m[:, D.SOURCE] == s) & (y == lab)
            if sel.sum() >= 50:
                parts.append("%s %s %.4f (%d)" % (name, what, p[sel].mean(), sel.sum()))
    rec = p[y == 1].mean()
    fpr = p[y == 0].mean()
    print("%s loss %.4f balanced acc %.4f recall %.4f fpr %.4f | %s" % (tag, loss, 0.5 * (rec + 1 - fpr), rec, fpr, " | ".join(parts)), flush=True)
    return loss


def fit_temperature(z, y, w):
    """Temperature that minimises the weighted log loss of sigmoid(z / T)."""
    zt, yt, wt = torch.from_numpy(z).double(), torch.from_numpy(y).double(), torch.from_numpy(w).double()
    log_t = torch.zeros(1, dtype=torch.double, requires_grad=True)
    opt = torch.optim.LBFGS([log_t], lr=0.5, max_iter=100)

    def closure():
        opt.zero_grad()
        loss = (wt * F.binary_cross_entropy_with_logits(zt / log_t.exp(), yt, reduction="none")).mean()
        loss.backward()
        return loss

    opt.step(closure)
    return float(log_t.exp())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", action="append", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--widths", default="8,16,32,64,96")
    ap.add_argument("--pools", default="")
    ap.add_argument("--epochs", type=int, default=14)
    ap.add_argument("--batch", type=int, default=256)
    ap.add_argument("--lr", type=float, default=3e-3)
    ap.add_argument("--wd", type=float, default=5e-5)
    ap.add_argument("--real-boost", type=float, default=2.0)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--threads", type=int, default=4)
    a = ap.parse_args()
    torch.set_num_threads(a.threads)
    torch.manual_seed(a.seed)
    rng = np.random.default_rng(a.seed)
    gen = torch.Generator().manual_seed(a.seed)

    xt, mt = load(a.data, "train")
    xv, mv = load(a.data, "val")
    if a.limit:
        pick = rng.permutation(len(xt))[:a.limit]
        xt, mt = xt[pick], mt[pick]
    yt = mt[:, D.LABEL].astype(np.float32)
    wt = weights(mt, a.real_boost)
    print("train %d (hands %d), val %d (hands %d)" % (len(xt), int(yt.sum()), len(xv), int(mv[:, D.LABEL].sum())), flush=True)

    pools = [int(v) for v in a.pools.split(",")] if a.pools else None
    model = HandNet([int(v) for v in a.widths.split(",")], pools)
    params, madds = model.counts()
    print("widths %s pools %s: %d parameters, %d multiply-adds" % (model.widths, model.pools, params, madds), flush=True)
    ema = HandNet(model.widths, model.pools)
    ema.load_state_dict(model.state_dict())
    steps = a.epochs * (len(xt) // a.batch)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=a.wd)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=a.lr, total_steps=steps, pct_start=0.08)
    best = (float("inf"), None, -1)
    step, t0 = 0, time.time()
    for epoch in range(a.epochs):
        model.train()
        order = rng.permutation(len(xt))
        run, seen = 0.0, 0
        for i in range(0, len(order) - a.batch + 1, a.batch):
            idx = np.sort(order[i:i + a.batch])
            xb = augment(torch.from_numpy(xt[idx]).float().div(255).unsqueeze(1), gen)
            loss = (torch.from_numpy(wt[idx]) * F.binary_cross_entropy_with_logits(model(xb), torch.from_numpy(yt[idx]), reduction="none")).mean()
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            sched.step()
            step += 1
            decay = min(0.999, (1 + step) / (10 + step))
            with torch.no_grad():
                for pe, pm in zip(ema.parameters(), model.parameters()):
                    pe.mul_(decay).add_(pm, alpha=1 - decay)
                for be, bm in zip(ema.buffers(), model.buffers()):
                    be.copy_(bm)
            run += loss.item() * len(idx)
            seen += len(idx)
        zv = logits(ema, xv)
        vloss = report(zv, mv, "epoch %2d train loss %.4f (%.0f s) val" % (epoch + 1, run / max(seen, 1), time.time() - t0))
        if vloss < best[0]:
            best = (vloss, {k: v.clone() for k, v in ema.state_dict().items()}, epoch + 1)
    ema.load_state_dict(best[1])
    zv = logits(ema, xv)
    yv = mv[:, D.LABEL].astype(np.float64)
    wv = weights(mv, 1.0).astype(np.float64)
    temp = fit_temperature(zv.astype(np.float64), yv, wv)
    before = float((wv * np.logaddexp(0, np.where(yv == 1, -zv, zv))).mean())
    after = float((wv * np.logaddexp(0, np.where(yv == 1, -zv / temp, zv / temp))).mean())
    print("best epoch %d, temperature %.4f, val log loss %.4f -> %.4f" % (best[2], temp, before, after), flush=True)
    counts = {
        "train_pos": int((yt == 1).sum()),
        "train_neg": int((yt == 0).sum()),
        "train_synth_pos": int(((yt == 1) & np.isin(mt[:, D.SOURCE], (1, 2))).sum()),
        "train_real_pos": int(((yt == 1) & np.isin(mt[:, D.SOURCE], (3, 4))).sum()),
    }
    torch.save({"state": best[1], "widths": model.widths, "pools": model.pools, "temperature": temp, "counts": counts, "args": vars(a)}, a.out)
    print("saved", a.out, counts)


if __name__ == "__main__":
    main()
