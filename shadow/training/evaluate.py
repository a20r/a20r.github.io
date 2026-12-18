"""Held-out evaluation of a checkpoint on crop files: per-source rates, calibration, mistake sheets.

Usage: python3 evaluate.py --ckpt CKPT.pt --data DIR [--sheets DIR --tag NAME] [--split test]
"""
import argparse

import numpy as np

import data as D
from export import load, probs


def rates(p, m, title):
    y = m[:, D.LABEL]
    print(title)
    for s, name in D.SOURCES.items():
        for lab, what in ((1, "recall"), (0, "false-positive rate")):
            sel = (m[:, D.SOURCE] == s) & (y == lab)
            if sel.sum() >= 20:
                print("  %-12s %-19s %.4f  (n %d, mean p %.3f)" % (name, what, (p[sel] >= 0.5).mean(), sel.sum(), p[sel].mean()))


def calibration(p, y, bins=10):
    """Expected calibration error and the reliability table over equal-width bins."""
    edges = np.linspace(0, 1, bins + 1)
    ece, rows = 0.0, []
    for lo, hi in zip(edges[:-1], edges[1:]):
        sel = (p >= lo) & (p < hi if hi < 1 else p <= hi)
        if sel.sum() == 0:
            continue
        conf, freq = p[sel].mean(), y[sel].mean()
        ece += sel.mean() * abs(conf - freq)
        rows.append((lo, hi, int(sel.sum()), conf, freq))
    return ece, rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--data", required=True)
    ap.add_argument("--split", default="test")
    ap.add_argument("--sheets")
    ap.add_argument("--tag", default="eval")
    a = ap.parse_args()
    model, ck = load(a.ckpt)
    t = ck["temperature"]
    shift = ck.get("shift", 0.0)
    for pattern, title in (("%s_*.u8" % a.split, "hard mix"), ("%sc_*.u8" % a.split, "clean frames")):
        x, m = D.load("%s/%s" % (a.data, pattern))
        if len(x) == 0:
            continue
        keep = m[:, D.LABEL] != 2
        x, m = x[keep], m[keep]
        p = probs(model, t, x, shift)
        y = m[:, D.LABEL]
        rates(p, m, "== %s %s, %d crops, temperature %.3f" % (a.split, title, len(x), t))
        real = np.isin(m[:, D.SOURCE], D.REAL)
        for name, sel in (("all", np.ones(len(y), bool)), ("real only", real)):
            pos, neg = sel & (y == 1), sel & (y == 0)
            if pos.sum() and neg.sum():
                rec, fpr = (p[pos] >= 0.5).mean(), (p[neg] >= 0.5).mean()
                print("  %-9s recall %.4f (n %d)  false-positive rate %.4f (n %d)  balanced accuracy %.4f" % (name, rec, pos.sum(), fpr, neg.sum(), 0.5 * (rec + 1 - fpr)))
        # What moving the decision threshold could buy on the real crops.
        pos, neg = real & (y == 1), real & (y == 0)
        if pos.sum() and neg.sum():
            parts = []
            for thr in (0.3, 0.4, 0.5, 0.6, 0.7, 0.8):
                parts.append("%.1f: %.3f/%.3f" % (thr, (p[pos] >= thr).mean(), (p[neg] >= thr).mean()))
            print("  real recall/false-positive rate by threshold: " + "  ".join(parts))
        # Calibration with both classes weighted equally, raw logits against temperature-scaled ones.
        w = np.where(y == 1, 0.5 / max((y == 1).sum(), 1), 0.5 / max((y == 0).sum(), 1))
        for name, q in (("T = 1", probs(model, 1.0, x, shift)), ("T = %.3f" % t, p)):
            nll = -(w * np.log(np.clip(np.where(y == 1, q, 1 - q), 1e-7, 1))).sum()
            idx = np.random.default_rng(0).choice(len(y), size=200000, p=w / w.sum())
            ece, rows = calibration(q[idx], y[idx])
            print("  calibration %-10s class-balanced log loss %.4f  ECE %.4f" % (name, nll, ece))
            if name != "T = 1":
                print("    " + "  ".join("%.1f-%.1f: %.2f/%.2f" % (lo, hi, conf, freq) for lo, hi, _, conf, freq in rows))
        if a.sheets:
            for name, sel in (("real", real), ("synth", ~real)):
                pos = np.flatnonzero(sel & (y == 1))
                neg = np.flatnonzero(sel & (y == 0))
                kind = title.split()[0]
                lo = pos[np.argsort(p[pos])[:128]]
                D.sheet(x[lo], "%s/%s_%s_%s_lowest_hands.png" % (a.sheets, a.tag, kind, name), ["%.2f %s" % (p[i], D.SOURCES[int(m[i, D.SOURCE])][:5]) for i in lo])
                hi = neg[np.argsort(-p[neg])[:128]]
                D.sheet(x[hi], "%s/%s_%s_%s_highest_nonhands.png" % (a.sheets, a.tag, kind, name), ["%.2f %s" % (p[i], D.SOURCES[int(m[i, D.SOURCE])][:5]) for i in hi])


if __name__ == "__main__":
    main()
