"""Keeps the crops a trained network finds hard, plus a random share of the rest, from freshly generated training files.

Usage: python3 mine.py --ckpt CKPT.pt --src DIR --out DIR [--keep 0.15] [--hard 0.2]
Only files named train_*.u8 are read, so held-out images can never enter through mining.
"""
import argparse
import glob
import os

import numpy as np

import data as D
from export import load, probs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--keep", type=float, default=0.15)
    ap.add_argument("--hard", type=float, default=0.2)
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args()
    model, ck = load(a.ckpt)
    rng = np.random.default_rng(a.seed)
    os.makedirs(a.out, exist_ok=True)
    for path in sorted(glob.glob(a.src + "/train_*.u8")):
        x, m = D.load(path)
        p = probs(model, ck["temperature"], x, ck.get("shift", 0.0))
        y = m[:, D.LABEL]
        # A crop is hard when the network is on the wrong side or close to it.
        hard = ((y == 1) & (p < 1 - a.hard)) | ((y == 0) & (p > a.hard))
        keep = (y != 2) & (hard | (rng.random(len(y)) < a.keep))
        name = os.path.basename(path)
        x[keep].tofile(os.path.join(a.out, name))
        m[keep].astype("<f4").tofile(os.path.join(a.out, name[:-3] + ".meta"))
        print("%s: %d crops, hard hands %d of %d, hard non-hands %d of %d, kept %d" % (
            name, len(y), int((hard & (y == 1)).sum()), int((y == 1).sum()), int((hard & (y == 0)).sum()), int((y == 0).sum()), int(keep.sum())), flush=True)


if __name__ == "__main__":
    main()
