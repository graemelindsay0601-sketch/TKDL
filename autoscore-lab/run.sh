set -e
mkdir -p autoscore-lab/out
python autoscore-lab/fetch.py 2>&1 | tail -3
cp autoscore-lab/models/test-sessions.json autoscore-lab/out/
echo "== train the board finder (no more tapping the board)"
(cd autoscore-lab && BOARD_STEPS=8000 ORIENT_STEPS=5000 REFINE_STEPS=4000 python train_board.py) 2>&1 | tee autoscore-lab/out/log-board.txt | tail -80
