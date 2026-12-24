set -e
mkdir -p autoscore-lab/out
python autoscore-lab/fetch.py 2>&1 | tail -3
mkdir -p /tmp/deps && (cd /tmp/deps && npm init -y >/dev/null && npm i -s sharp yaml onnxruntime-node >/dev/null)
cp autoscore-lab/models/test-sessions.json autoscore-lab/out/
echo "== train the 'where' model (straightened board view)"
(cd autoscore-lab && python train_where.py) 2>&1 | tee autoscore-lab/out/log-where.txt | tail -40
echo "== everything on the held-out sessions"
MODEL=autoscore-lab/models/tip.onnx WHERE=autoscore-lab/out/where.onnx TEST_SESSIONS=autoscore-lab/out/test-sessions.json BENCH_DEPS=/tmp/deps/node_modules \
  node autoscore-lab/bench.ts autoscore-lab/data/throws autoscore-lab/out 2>&1 | tail -150 > autoscore-lab/out/log-bench-heldout.txt
mv autoscore-lab/out/results.json autoscore-lab/out/results-heldout.json
cat autoscore-lab/out/results-heldout.json
