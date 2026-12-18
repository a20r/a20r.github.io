#!/bin/sh
# Rebuilds the crop sets, trains, mines hard cases, trains again and exports the weights.
# Usage: pipeline.sh DATA WORK   DATA holds the downloaded sets (see its MANIFEST.md), WORK receives crops and checkpoints.
set -eu

data=$1
work=$2
here=$(cd "$(dirname "$0")" && pwd)
engine="$here/../engine"
target=${CARGO_TARGET_DIR:-"$engine/target"}
coco="$work/coco"
r1="$work/r1"
pool="$work/r2pool"
r2="$work/r2"

(cd "$engine" && cargo build --release -p umbra-tools --bin umbra-dataset --bin umbra-accept)
# -I: the annotation files are downloads, so Python must not pick up code from their folders.
python3 -I "$here/coco_extract.py" "$data/coco/annotations" "$data/coco_photos/list.tsv" "$coco"

# tag source split frames mode seed
gen() {
  "$target/release/umbra-dataset" --data "$data" --coco "$coco" --out "$1" --tag "$2" --source "$3" --split "$4" --n "$5" --mode "$6" --seed "$7"
}

# Held-out sets first: one clean subject per frame, then the hard mix. HGR is evaluation only and exists in no other split.
gen "$r1" testc_rps rps test 2200 clean 11
gen "$r1" testc_sld sld test 1800 clean 11
gen "$r1" testc_hgr hgr test 3200 clean 11
gen "$r1" testc_coco coco test 6100 clean 11
gen "$r1" testc_sneg sneg test 4000 clean 11
gen "$r1" testc_synth synth test 6000 clean 11
gen "$r1" test_photo photo test 12600 train 11
gen "$r1" test_synth synth test 10000 train 12
gen "$r1" test_cartoon cartoon test 500 train 12
gen "$r1" test_rps rps test 3600 train 12
gen "$r1" test_sld sld test 2400 train 12
gen "$r1" test_hgr hgr test 4600 train 12
gen "$r1" test_sneg sneg test 6000 train 12
gen "$r1" test_coco coco test 9100 train 12
gen "$r1" val_synth synth val 12000 train 21
gen "$r1" val_cartoon cartoon val 600 train 21
gen "$r1" val_rps rps val 4300 train 21
gen "$r1" val_sld sld val 2400 train 21
gen "$r1" val_sneg sneg val 6000 train 21
gen "$r1" val_coco coco val 5100 train 21
gen "$r1" val_photo photo val 7200 train 21
gen "$r1" train_cartoon cartoon train 6000 train 31
gen "$r1" train_rps rps train 50000 train 31
gen "$r1" train_sld sld train 45000 train 31
gen "$r1" train_photo photo train 63000 train 31
gen "$r1" train_sneg sneg train 70000 train 31
gen "$r1" train_coco coco train 90000 train 31
gen "$r1" train_synth synth train 200000 train 31

cd "$here"
python3 train.py --data "$r1" --out "$work/r1.pt" --widths 8,16,32,64,96 --epochs 5
python3 evaluate.py --ckpt "$work/r1.pt" --data "$r1" --sheets "$work/sheets" --tag r1

# Fresh training frames under new seeds. Only what the first network finds hard is kept, plus a random share.
gen "$pool" train_coco coco train 140000 train 41
gen "$pool" train_sneg sneg train 80000 train 41
gen "$pool" train_synth synth train 160000 train 41
gen "$pool" train_rps rps train 50000 train 41
gen "$pool" train_sld sld train 45000 train 41
gen "$pool" train_photo photo train 63000 train 41
python3 mine.py --ckpt "$work/r1.pt" --src "$pool" --out "$r2" --keep 0.15 --hard 0.2

python3 train.py --data "$r1" --data "$r2" --out "$work/final.pt" --widths 8,16,32,64,64,128 --pools 1,1,1,0,1,0 --epochs 5 --seed 1
# The decision point is set on validation: 3.5% of the real non-hand validation crops may pass, which keeps false boxes per frame under 5%.
python3 calibrate.py --ckpt "$work/final.pt" --data "$r1" --target-fpr 0.035
python3 evaluate.py --ckpt "$work/final.pt" --data "$r1" --sheets "$work/sheets" --tag final

# The header carries the acceptance results, so export, measure through the whole pipeline, then export again with them.
weights="$engine/vision/weights/hand.bin"
fixture="$engine/vision/tests/fixtures/nn_parity.bin"
python3 export.py --ckpt "$work/final.pt" --out "$weights" --fixture "$fixture" --crops "$r1"
(cd "$engine" && cargo build --release -p umbra-tools --bin umbra-accept)
"$target/release/umbra-accept" --data "$data" --coco "$coco" --out "$work/accept" | tee "$work/accept.txt"
metrics=$(awk '/^METRICS/ { print $3 "," $5 "," $7 }' "$work/accept.txt")
python3 export.py --ckpt "$work/final.pt" --out "$weights" --metrics "$metrics" --fixture "$fixture" --crops "$r1"
