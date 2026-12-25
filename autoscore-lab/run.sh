set -e
mkdir -p autoscore-lab/out
python autoscore-lab/fetch.py 2>&1 | tail -3
cp autoscore-lab/models/test-sessions.json autoscore-lab/out/
echo "== board from its colours vs the hand-marked board"
pip install -q onnxruntime 2>&1 | tail -1; (cd autoscore-lab && python bench_colour.py) 2>&1 | tee autoscore-lab/out/log-colour.txt | tail -30
