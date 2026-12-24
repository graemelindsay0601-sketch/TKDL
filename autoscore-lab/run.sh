set -e
mkdir -p autoscore-lab/out
python autoscore-lab/explore.py 2>&1 | tee autoscore-lab/out/log.txt
