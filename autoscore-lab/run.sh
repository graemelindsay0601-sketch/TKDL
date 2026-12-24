set -e
mkdir -p autoscore-lab/out
python autoscore-lab/fetch.py 2>&1 | tail -3
mkdir -p /tmp/deps && (cd /tmp/deps && npm init -y >/dev/null && npm i -s sharp yaml >/dev/null)
BENCH_DEPS=/tmp/deps/node_modules node autoscore-lab/bench.ts autoscore-lab/data/throws autoscore-lab/out 2>&1 | tee autoscore-lab/out/log.txt | tail -60
