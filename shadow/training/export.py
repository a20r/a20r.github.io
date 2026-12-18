"""Writes the trained network as engine/vision/weights/hand.bin and a parity fixture for the Rust tests.

Usage: python3 export.py --ckpt CKPT.pt --out hand.bin [--metrics ACC,RECALL,FPR] [--fixture FILE --crops DIR]
File layout (little-endian): "UMBN", version, input side, conv layer count, temperature, eight info floats,
then cin, cout, pooled per layer, the linear input width, and the float32 weights in layer order.
"""
import argparse
import struct

import numpy as np
import torch

import data as D
from model import HandNet, folded

VERSION = 1


def load(path):
    ck = torch.load(path, map_location="cpu", weights_only=False)
    model = HandNet(ck["widths"], ck.get("pools"))
    model.load_state_dict(ck["state"])
    model.eval()
    return model, ck


def write_weights(model, ck, metrics, path):
    layers, fc_w, fc_b = folded(model)
    fc_b += ck.get("shift", 0.0)
    c = ck["counts"]
    info = [c["train_pos"], c["train_neg"], c["train_synth_pos"], c["train_real_pos"], metrics[0], metrics[1], metrics[2], 0.0]
    out = bytearray(b"UMBN")
    out += struct.pack("<III", VERSION, 48, len(layers))
    out += struct.pack("<f", ck["temperature"])
    out += struct.pack("<8f", *info)
    for i, (w, _) in enumerate(layers):
        out += struct.pack("<III", w.shape[1], w.shape[0], 1 if model.pooled(i) else 0)
    out += struct.pack("<I", fc_w.numel())
    for w, b in layers:
        out += w.numpy().astype("<f4").tobytes()
        out += b.numpy().astype("<f4").tobytes()
    out += fc_w.numpy().astype("<f4").tobytes()
    out += struct.pack("<f", fc_b)
    with open(path, "wb") as f:
        f.write(out)
    return len(out)


@torch.no_grad()
def probs(model, temperature, x, shift=0.0):
    """Calibrated probabilities exactly as the engine computes them: float32 crop / 255, logit / T, sigmoid."""
    out = []
    for i in range(0, len(x), 2048):
        xb = torch.from_numpy(x[i:i + 2048]).float().div(255).unsqueeze(1)
        out.append(torch.sigmoid((model(xb) + shift) / temperature))
    return torch.cat(out).numpy().astype(np.float32) if out else np.zeros(0, np.float32)


def write_fixture(model, ck, crops_dir, path, n=512, seed=7):
    x, m = D.load("%s/test_*.u8" % crops_dir)
    rng = np.random.default_rng(seed)
    pick = []
    sources = sorted(set(m[:, D.SOURCE].astype(int)))
    for s in sources:
        idx = np.flatnonzero(m[:, D.SOURCE] == s)
        pick.extend(rng.permutation(idx)[: n // len(sources) + 1])
    # Small sources leave the sample short of n: top it up from the rest.
    rest = np.setdiff1d(np.arange(len(x)), pick)
    pick = np.concatenate([np.array(pick, dtype=np.int64), rng.permutation(rest)[: max(0, n - len(pick))]])
    pick = np.array(sorted(rng.permutation(pick)[:n]))
    x = x[pick]
    p = probs(model, ck["temperature"], x, ck.get("shift", 0.0))
    with open(path, "wb") as f:
        f.write(b"UMBP")
        f.write(struct.pack("<I", len(x)))
        for crop, prob in zip(x, p):
            f.write(crop.tobytes())
            f.write(struct.pack("<f", float(prob)))
    return len(x), p


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--metrics", default="0,0,0")
    ap.add_argument("--fixture")
    ap.add_argument("--crops")
    a = ap.parse_args()
    model, ck = load(a.ckpt)
    metrics = [float(v) for v in a.metrics.split(",")]
    size = write_weights(model, ck, metrics, a.out)
    params, madds = model.counts()
    print("wrote %s: %d bytes, widths %s, %d parameters, %d multiply-adds, temperature %.4f" % (a.out, size, model.widths, params, madds, ck["temperature"]))
    if a.fixture:
        n, p = write_fixture(model, ck, a.crops, a.fixture)
        print("wrote %s: %d crops, probabilities %.4f to %.4f" % (a.fixture, n, p.min(), p.max()))


if __name__ == "__main__":
    main()
