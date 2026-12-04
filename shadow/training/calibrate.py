"""Fits the temperature and the logit shift of a checkpoint on the validation crops and stores them in it.

Usage: python3 calibrate.py --ckpt CKPT.pt --data DIR [--data DIR ...] [--no-shift] [--target-fpr F]
The mined training set holds more hard shapes than a camera would show, so the decision point is set on validation, never on test.
"""
import argparse

import numpy as np
import torch
import torch.nn.functional as F

import data as D
from export import load, probs


def fit(z, y, w, with_shift=True, shift=0.0):
    """Temperature T and shift b that minimise the weighted log loss of sigmoid((z + b) / T). A fixed shift is kept."""
    zt, yt, wt = torch.from_numpy(z).double(), torch.from_numpy(y).double(), torch.from_numpy(w).double()
    log_t = torch.zeros(1, dtype=torch.double, requires_grad=True)
    b = torch.full((1,), float(shift), dtype=torch.double, requires_grad=with_shift)
    opt = torch.optim.LBFGS([log_t, b] if with_shift else [log_t], lr=0.5, max_iter=200)

    def closure():
        opt.zero_grad()
        loss = (wt * F.binary_cross_entropy_with_logits((zt + b) / log_t.exp(), yt, reduction="none")).sum() / wt.sum()
        loss.backward()
        return loss

    opt.step(closure)
    return log_t.exp().item(), b.item()


def balanced(y):
    """Weights that give hands and non-hands the same total."""
    return np.where(y == 1, 0.5 / max((y == 1).sum(), 1), 0.5 / max((y == 0).sum(), 1))


def log_loss(z, y, w, t, b):
    q = (z + b) / t
    return float((w * np.logaddexp(0, np.where(y == 1, -q, q))).sum() / w.sum())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--data", action="append", required=True)
    ap.add_argument("--no-shift", action="store_true")
    ap.add_argument("--target-fpr", type=float, default=0.0)
    a = ap.parse_args()
    model, ck = load(a.ckpt)
    xs, ms = zip(*[D.load("%s/val_*.u8" % d, labelled_only=True) for d in a.data])
    x, m = np.concatenate(xs), np.concatenate(ms)
    y = m[:, D.LABEL].astype(np.float64)
    # Raw logits: temperature 1 and no shift.
    p = probs(model, 1.0, x).astype(np.float64).clip(1e-12, 1 - 1e-12)
    z = np.log(p) - np.log1p(-p)
    w = balanced(y)
    real = np.isin(m[:, D.SOURCE], D.REAL)
    if a.target_fpr > 0:
        # The shift that lets exactly this share of the real non-hand validation crops through, then the temperature.
        b = -float(np.quantile(z[real & (y == 0)], 1 - a.target_fpr))
        t, b = fit(z, y, w, False, b)
    else:
        t, b = fit(z, y, w, not a.no_shift)
    print("validation crops %d (hands %d)" % (len(y), int(y.sum())))
    print("class-balanced log loss: raw %.4f, stored (T %.4f, shift %.4f) %.4f, fitted (T %.4f, shift %.4f) %.4f" % (
        log_loss(z, y, w, 1.0, 0.0), ck["temperature"], ck.get("shift", 0.0), log_loss(z, y, w, ck["temperature"], ck.get("shift", 0.0)), t, b, log_loss(z, y, w, t, b)))
    for name, tt, bb in (("raw", 1.0, 0.0), ("fitted", t, b)):
        hit = (z + bb) / tt >= 0
        print("  %-6s recall %.4f  false-positive rate %.4f | real crops: recall %.4f  false-positive rate %.4f" % (
            name, hit[y == 1].mean(), hit[y == 0].mean(), hit[real & (y == 1)].mean(), hit[real & (y == 0)].mean()))
    ck["temperature"], ck["shift"] = t, b
    torch.save(ck, a.ckpt)
    print("stored in", a.ckpt)


if __name__ == "__main__":
    main()
