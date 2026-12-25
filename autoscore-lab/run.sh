set -e
mkdir -p autoscore-lab/out
python autoscore-lab/fetch.py 2>&1 | tail -3
cp autoscore-lab/models/test-sessions.json autoscore-lab/out/
echo "== board finder round 3: all 81 board points, robust fit, zoom and repeat"
(cd autoscore-lab && BOARD_STEPS=8000 BS=16 python train_board81.py) 2>&1 | tee autoscore-lab/out/log-board81.txt | tail -60
