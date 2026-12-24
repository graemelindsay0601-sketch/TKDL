set -e
mkdir -p autoscore-lab/out
python autoscore-lab/fetch.py 2>&1 | tail -3
mkdir -p /tmp/deps && (cd /tmp/deps && npm init -y >/dev/null && npm i -s sharp yaml onnxruntime-node >/dev/null)
echo "== 1. picture comparison only, every labelled dart"
BENCH_DEPS=/tmp/deps/node_modules node autoscore-lab/bench.ts autoscore-lab/data/throws autoscore-lab/out 2>&1 | tail -80 > autoscore-lab/out/log-bench.txt
mv autoscore-lab/out/results.json autoscore-lab/out/results-all.json
echo "== 2. train the tip model"
python autoscore-lab/train.py 2>&1 | tee autoscore-lab/out/log-train.txt | tail -60
echo "== 3. everything, including the model, on the held-out sessions only"
MODEL=autoscore-lab/out/tip.onnx TEST_SESSIONS=autoscore-lab/out/test-sessions.json BENCH_DEPS=/tmp/deps/node_modules \
  node autoscore-lab/bench.ts autoscore-lab/data/throws autoscore-lab/out 2>&1 | tail -80 > autoscore-lab/out/log-bench-heldout.txt
mv autoscore-lab/out/results.json autoscore-lab/out/results-heldout.json
cat autoscore-lab/out/results-heldout.json
