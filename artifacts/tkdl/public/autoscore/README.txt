TKDL Autoscore Lab models

where.onnx  finds the new dart on a straightened, face-on view of the board (before and after pictures)
tip.onnx    pinpoints the dart's tip in a close-up of the real picture
board.onnx  finds the board (bull and four points on the double ring) so nobody has to tap it
refine.onnx sharpens each of those points from a close-up

Trained by autoscore-lab/train_where.py, train.py and train_board.py (TKDL repository, autoscore-lab branch) on the
dartscribe dataset by Ercan Akyurek (https://huggingface.co/datasets/geforcefan/dartscribe), licensed CC BY-SA 4.0.
These model files are shared under the same licence, CC BY-SA 4.0.

Held-out test (1,941 real darts from sessions not used in training): 83% of darts scored exactly right with both
models together; typical tip error 1.4 mm.

Board finder, held-out phone pictures: board points within 1.3 mm typically (9 in 10 within 3.2 mm); with a
perfectly found dart, 95% would score the same as with the hand-marked board. Phones turned on their side are weaker.
