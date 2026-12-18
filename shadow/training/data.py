"""Loading of the crop files written by umbra-dataset, and contact sheets of crops."""
import glob
import os

import numpy as np
from PIL import Image, ImageDraw

CROP = 48
META = 16
# Columns of the metadata rows, see tools/src/dataset.rs.
LABEL, SOURCE, SPLIT, GROUP, SCORE, COVER, HAND_SHARE, VIS, OTHER, PALM, EXTRA, FIT, SIDE, FRAME_W, INDEX, FLAGS = range(META)
SOURCES = {1: "synth", 2: "cartoon", 3: "rps", 4: "sld", 5: "hgr", 6: "synth-neg", 7: "coco", 8: "coco-person", 9: "photo", 10: "spurious"}
REAL = (3, 4, 5, 7, 8, 9)


def load(pattern, labelled_only=False):
    """Returns (crops uint8 N x 48 x 48 with 255 = shadow, meta float32 N x 16) for every file that matches."""
    xs, ms = [], []
    for path in sorted(glob.glob(pattern)):
        if not path.endswith(".u8"):
            continue
        m = np.fromfile(path[:-3] + ".meta", dtype="<f4").reshape(-1, META)
        x = np.fromfile(path, dtype=np.uint8).reshape(-1, CROP, CROP)
        assert len(x) == len(m), path
        m = relabel(m)
        if labelled_only:
            # Dropping the ambiguous rows per file keeps the peak memory near one copy of the data.
            keep = m[:, LABEL] != 2
            x, m = x[keep], m[keep]
        xs.append(x)
        ms.append(m)
    if not xs:
        return np.zeros((0, CROP, CROP), np.uint8), np.zeros((0, META), np.float32)
    return np.concatenate(xs), np.concatenate(ms)


def relabel(m):
    """The label rule of tools/src/dataset.rs, applied again so that files written before a rule change agree with it."""
    # Slivers of a hand and hands lost in a larger shape are not hands.
    amb = m[:, LABEL] == 2
    partial = amb & (m[:, VIS] < 0.3)
    merged = amb & (m[:, OTHER] >= 0.5) & (m[:, HAND_SHARE] < 0.15)
    m[partial | merged, LABEL] = 0
    # Hands only a few cells across, and synthetic hands seen edge-on, have no shape left to tell.
    pos = m[:, LABEL] == 1
    tiny = pos & (m[:, SIDE] < 16)
    edge_on = pos & (m[:, SOURCE] == 1) & (np.abs(m[:, EXTRA]) > 1.25)
    m[tiny | edge_on, LABEL] = 2
    return m


def sheet(crops, path, captions=None, cols=16, scale=2):
    """Saves a grid of crops drawn as shadows on light, with an optional short caption under each."""
    n = len(crops)
    if n == 0:
        return
    cell = CROP * scale
    pad = 11 if captions is not None else 1
    rows = (n + cols - 1) // cols
    img = Image.new("L", (cols * (cell + 1), rows * (cell + pad)), 90)
    draw = ImageDraw.Draw(img)
    for i in range(n):
        tile = Image.fromarray(255 - crops[i]).resize((cell, cell), Image.NEAREST)
        x, y = (i % cols) * (cell + 1), (i // cols) * (cell + pad)
        img.paste(tile, (x, y))
        if captions is not None:
            draw.text((x + 1, y + cell), str(captions[i]), fill=255)
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    img.save(path)
