TKDL Autoscore Lab models

where.onnx  finds the new dart on a straightened, face-on view of the board (before and after pictures)
tip.onnx    pinpoints the dart's tip in a close-up of the real picture
board81.onnx finds the board (the bull and all 80 wire-and-ring crossings) so nobody has to tap it

Trained by autoscore-lab/train_where.py, train.py and train_board81.py (TKDL repository, autoscore-lab branch) on the
dartscribe dataset by Ercan Akyurek (https://huggingface.co/datasets/geforcefan/dartscribe), licensed CC BY-SA 4.0.
These model files are shared under the same licence, CC BY-SA 4.0.

Held-out test (1,941 real darts from sessions not used in training): 83% of darts scored exactly right with both
models together; typical tip error 1.4 mm.

