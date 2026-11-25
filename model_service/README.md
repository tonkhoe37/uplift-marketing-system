# Model Service & Nghiên cứu Uplift — Người 1

Phần Model của hệ thống phân bổ can thiệp marketing dựa trên Uplift Modeling (Nhóm 14), gồm:
1. **Pipeline nghiên cứu offline:** kiểm tra dữ liệu → chia dữ liệu → train → kiểm tra ổn định → khóa protocol → đánh giá trên test.
2. **Model Service** (FastAPI, cổng 8001): 4 API theo `contracts/openapi-model.yaml` cho Backend gọi.

**Dữ liệu:** Criteo Uplift Prediction Dataset v2.1 (RCT, `treatment` 1/0, outcome `conversion`, 12 feature `f0`–`f11`). Đề cương chọn MT-LIFT, nhưng các link tải chính thức đã bị gỡ hoặc giới hạn quyền, nên dùng dữ liệu dự phòng là Criteo (ghi trong `research/protocol.md`).

---

## 1. Cấu trúc thư mục

```text
model-service/
├── config.yaml              # cấu hình cho dữ liệu thật (Criteo)
├── config.synthetic.yaml    # cấu hình cho dữ liệu giả (chạy thử)
├── uplift/                  # thư viện lõi, dùng chung cho pipeline và service
│   ├── config.py            #   đọc và kiểm tra config
│   ├── data.py              #   đọc dữ liệu, tạo T/Y, chia train/validation/test
│   ├── features.py          #   tiền xử lý (imputer + scaler), chuyển JSON -> ma trận
│   ├── models.py            #   Random (sha256), Response, S-Learner, T-Learner
│   ├── metrics.py           #   IPW, Incremental@K, Qini, AUUC, calibration, SMD, ATE
│   ├── bootstrap.py         #   paired bootstrap tính CI 95% cho Incremental và Δ
│   ├── evaluate.py          #   tính toàn bộ kết quả, thẻ Q1–Q7, kết luận
│   ├── report.py            #   dựng và kiểm tra JSON EvaluationReport theo schema
│   └── results_md.py        #   sinh research/results.md và biểu đồ
├── scripts/                 # mỗi file một bước chạy
│   ├── download_criteo.py   #   tải dữ liệu thật
│   ├── make_synthetic.py    #   sinh dữ liệu giả cùng cấu trúc
│   ├── audit.py             #   bước 0: kiểm tra dữ liệu -> research/data_audit.md
│   ├── prepare.py           #   bước 1: chia dữ liệu, tính propensity
│   ├── train.py             #   bước 2: train, chọn mô hình trên validation
│   ├── stability.py         #   bước 3: chia lại 5 lần, đo trên validation (Q7)
│   ├── freeze.py            #   bước 4: khóa protocol
│   ├── evaluate_test.py     #   bước 5: đánh giá trên test (chỉ một lần)
│   ├── export_demo.py       #   bước 6: xuất 2.000 khách cho demo
│   └── run_all.py           #   chạy liền các bước
├── app/                     # Model Service
│   ├── main.py              #   4 endpoint
│   ├── validation.py        #   kiểm tra đầu vào theo thứ tự trong hợp đồng
│   ├── scoring.py           #   nạp artifact một lần, chấm điểm
│   ├── errors.py            #   định dạng lỗi chuẩn, ghi đè lỗi FastAPI
│   └── settings.py          #   biến môi trường
├── contracts/openapi-model.yaml   # hợp đồng API (không sửa)
├── tools/check_model_contract.py  # kiểm tra service đúng hợp đồng
├── research/                # protocol.md, data_audit.md, results.md, figures/
├── artifacts/               # (sinh ra) models/, model_meta.json, evaluation_report.json, demo_candidates.csv
├── data/                    # (sinh ra) raw/, processed/, synthetic/
├── tests/                   # pytest
├── requirements.txt
└── Dockerfile
```

---

## 2. Cài đặt

Cần Python 3.10 trở lên.

```bash
cd model-service
python -m venv .venv
# Windows: .venv\Scripts\activate     |  Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
```

---

## 3. Chạy thử nhanh trên dữ liệu giả (khoảng 1 phút)

Để kiểm tra mọi thứ chạy được trước khi tải dữ liệu thật:

```bash
python scripts/run_all.py --config config.synthetic.yaml --synthetic
uvicorn app.main:app --port 8001
```

Kết quả có nhãn **MOCK** (`mock: true`), **không dùng cho báo cáo**.

---

## 4. Chạy trên dữ liệu thật (Criteo) — làm lần lượt từng bước

```bash
# Tải dữ liệu (~311 MB, có kiểm tra checksum). Máy RAM < 8 GB thì thêm --percent10
# Nếu không tải được, tải tay file criteo-research-uplift-v2.1.csv.gz rồi chạy:
#   python scripts/download_criteo.py --file đường/dẫn/criteo-research-uplift-v2.1.csv.gz
python scripts/download_criteo.py

# Nếu trước đó đã chạy thử dữ liệu giả, xóa kết quả cũ
#   Mac/Linux: rm -rf artifacts/* data/processed
#   Windows  : rmdir /s /q artifacts data\processed  (rồi tạo lại thư mục artifacts)

python scripts/audit.py          # bước 0 -> đọc research/data_audit.md
python scripts/prepare.py        # bước 1
python scripts/train.py          # bước 2 (khoảng 3–10 phút)
python scripts/stability.py      # bước 3

# Điền các ô "……" trong research/protocol.md theo kết quả các bước trên
python scripts/freeze.py         # bước 4: khóa protocol

python scripts/evaluate_test.py  # bước 5: CHỈ CHẠY MỘT LẦN
python scripts/export_demo.py    # bước 6

pip freeze > requirements.lock   # ghi lại phiên bản thư viện (Docker sẽ dùng file này)
```

**Kết quả sinh ra:**

| File | Dùng cho |
|---|---|
| `research/data_audit.md` | Phần Dữ liệu của báo cáo |
| `artifacts/model_meta.json`, `artifacts/models/*.joblib` | Model Service nạp khi khởi động |
| `artifacts/evaluation_report.json` | API `/v1/evaluation` (Backend chuyển cho Frontend) |
| `research/results.md`, `research/figures/*.png` | Bảng và biểu đồ cho báo cáo, slide |
| `artifacts/demo_candidates.csv` | File khách hàng để demo trên web app |

**Cơ chế bảo vệ kết quả:**
- `evaluate_test.py` từ chối chạy nếu chưa khóa protocol, nếu `protocol.md` hay `config.yaml` bị sửa sau khi khóa, hoặc nếu test đã được đánh giá rồi.
- `train.py` từ chối train lại sau khi đã khóa.

---

## 5. Chạy Model Service

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8001
```

| Endpoint | Chức năng |
|---|---|
| `GET /health` | `{status, ready, model_version}`; luôn trả 200 |
| `GET /v1/info` | Feature, phiên bản, treatment, phương pháp hỗ trợ |
| `POST /v1/predict` | Chấm điểm tối đa 1.000 khách mỗi lần |
| `GET /v1/evaluation` | Báo cáo đánh giá; trả `pending` khi chưa có |

Tài liệu API tương tác: http://localhost:8001/docs

Biến môi trường:
- `MODEL_ARTIFACT_DIR` (mặc định `artifacts`)
- `EVALUATION_REPORT_PATH` (mặc định `artifacts/evaluation_report.json`)
- `MODEL_CONFIG` (dùng khi chưa có artifact, mặc định `config.yaml`)

**Docker:**

```bash
docker build -t uplift-model .
docker run -p 8001:8001 -v ./artifacts:/app/artifacts:ro uplift-model
```

---

## 6. Kiểm thử

```bash
python -m pytest -q tests                                     # 19 test
python tools/check_model_contract.py --url http://localhost:8001   # phải 0 FAIL
```

Với dữ liệu giả sẽ có 3 WARN về mock, như vậy là bình thường. Với dữ liệu thật thì không còn WARN.

---

## 7. Bàn giao

- **Cho Người 2 (Backend):** URL service (`http://localhost:8001`, trong Docker là `http://model-service:8001`). Danh sách feature lấy từ `/v1/info`.
- **Cho Người 3 (Frontend, báo cáo):** `artifacts/demo_candidates.csv`, `research/results.md`, `research/figures/`, `research/data_audit.md`.

---

## 8. Ghi chú kỹ thuật

- **Propensity:** e = tỷ lệ T=1 trên train (khoảng 0,85 với Criteo), hằng số vì dữ liệu RCT.
- **Incremental@K:** tổng `u = T·Y/e − (1−T)·Y/(1−e)` trên các khách được chọn. Uplift chỉ chọn score > 0. Random dùng giá trị kỳ vọng `(k/n)·Σu`, đối chiếu thêm 20 seed.
- **CI 95%:** Poisson bootstrap ghép cặp. Mọi chính sách tính trên cùng trọng số, nên CI của Δ là CI trực tiếp. Nếu giá trị điểm hiếm khi rơi ra ngoài khoảng phân vị, CI được nới ra để chứa nó (chỉ làm rộng, không làm hẹp).
- **Outcome phụ `visit`:** chỉ phân tích thêm trong `results.md`, không đưa vào API.
- **Phiên bản thư viện:** mô hình lưu bằng joblib phải được nạp bằng **cùng phiên bản scikit-learn** lúc train. Vì vậy cần tạo `requirements.lock` trước khi build Docker.
- **Tài nguyên ước tính** với toàn bộ Criteo (13,9 triệu dòng):
  - Đã đo trên máy 2 CPU, 7 GB RAM: tải + chuyển Parquet ~1 phút; `audit.py` 15 giây; `prepare.py` 10 giây;
    `train.py` ~2,5 phút; `stability.py` ~2 phút; `evaluate_test.py` ~7 phút. Toàn bộ khoảng 15 phút.
  - Máy yếu: tải `--percent10`, hoặc chạy `train.py --fast`.
