"""
Huấn luyện nhanh duy nhất 1 model YOLOv8n (2 class: 0: room_label, 1: meter_reading)
và xuất ra ai-service/models/meter_region.onnx (dùng kết hợp OpenCV CLAHE + PaddleOCR ở Giai đoạn 2).

Chạy trên GTX 1650 (~2-4 phút):
  .\.venv\Scripts\python.exe meter_ocr/train_region.py --epochs 30 --batch 8
"""
import argparse
import os
import shutil

from ultralytics import YOLO

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DATA = os.path.join(BASE_DIR, "dataset", "meter_region", "data.yaml")
MODELS_DIR = os.path.join(BASE_DIR, "models")


def main():
    parser = argparse.ArgumentParser(description="Train YOLOv8n Region Detector (room_label + meter_reading)")
    parser.add_argument("--data", type=str, default=DEFAULT_DATA)
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--workers", type=int, default=0)
    args = parser.parse_args()

    if not os.path.exists(args.data):
        raise SystemExit(f"Không tìm thấy {args.data}. Chạy augment_real_meters.py trước!")

    os.makedirs(MODELS_DIR, exist_ok=True)
    model = YOLO("yolov8n.pt")
    results = model.train(
        data=args.data,
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        workers=args.workers,
        cache=False,
        fliplr=0.0,
        project=os.path.join(BASE_DIR, "runs_meter"),
        name="meter_region",
        exist_ok=True,
    )

    best_pt = os.path.join(str(results.save_dir), "weights", "best.pt")
    best_model = YOLO(best_pt)
    metrics = best_model.val(data=args.data, imgsz=args.imgsz, workers=args.workers)
    print(
        f"\n[EVAL VALID] mAP@50: {metrics.box.map50:.4f} | "
        f"Precision: {metrics.box.mp:.4f} | Recall: {metrics.box.mr:.4f}"
    )

    try:
        test_metrics = best_model.val(data=args.data, split="test", imgsz=args.imgsz, workers=args.workers)
        print(
            f"[EVAL TEST ] mAP@50: {test_metrics.box.map50:.4f} | "
            f"Precision: {test_metrics.box.mp:.4f} | Recall: {test_metrics.box.mr:.4f}"
        )
    except Exception:
        pass

    onnx_path = best_model.export(format="onnx", imgsz=args.imgsz, simplify=True)
    target = os.path.join(MODELS_DIR, "meter_region.onnx")
    shutil.copy2(str(onnx_path), target)
    print(f"[HOÀN TẤT] Đã xuất trọng số tại: {target}")


if __name__ == "__main__":
    main()
