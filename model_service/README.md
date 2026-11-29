# Model Service & Nghiên cứu Uplift — Người 1

Phần Model của hệ thống phân bổ ưu đãi khách hàng dựa trên Uplift Modeling (Nhóm 14), gồm:
1. **Pipeline nghiên cứu offline:** tải dữ liệu → dựng feature → kiểm tra dữ liệu → chia dữ liệu → train → kiểm tra ổn định → khóa protocol → đánh giá trên test.
2. **Model Service** (FastAPI, cổng 8001): 4 API theo `contracts/openapi-model.yaml` cho Backend gọi.

**Dữ liệu: X5 RetailHero Uplift Modeling** (chuỗi siêu thị X5, Nga, cuộc thi RetailHero 2019). Đây là thí nghiệm
ngẫu nhiên: khoảng một nửa khách được liên lạc gửi ưu đãi (`treatment_flg = 1`), nửa còn lại không; outcome `target`
là khách có mua hay không. Nhóm tự tính 19 feature có ý nghĩa từ hồ sơ khách và lịch sử mua trước chiến dịch.

Lý do chọn X5 ghi trong `research/protocol.md` mục 0.

---

## 1. Cấu trúc thư mục

```text
model_service/
├── config.yaml              # cấu hình dữ liệu thật (X5)
├── config.synthetic.yaml    # cấu hình dữ liệu giả cùng cấu trúc X5 (chạy thử)
├── uplift/                  # thư viện lõi, dùng chung cho pipeline và service
│   ├── config.py            #   đọc và kiểm tra config
│   ├── data.py              #   đọc dữ liệu, tạo T/Y, chia train/validation/test
│   ├── features.py          #   tiền xử lý (imputer + scaler), chuyển JSON -> ma trận
│   ├── models.py            #   Random (sha256), Response, S-Learner, T-Learner
│   ├── metrics.py           #   IPW, Incremental@K, Qini, AUUC, calibration, SMD, ATE
│   ├── bootstrap.py         #   paired bootstrap tính CI 95% cho Incremental và Δ
│   ├── evaluate.py          #   tính toàn bộ kết quả, thẻ Q1–Q7, kết luận
│   ├── budget.py            #   đường ngân sách (khách mua tăng thêm, khách mua khi được can thiệp, số suất theo K) + ước lượng Hajek
│   ├── report.py            #   dựng và kiểm tra JSON EvaluationReport theo schema
│   └── results_md.py        #   sinh research/results.md và biểu đồ
├── scripts/
│   ├── download_x5.py       #   tải 3 file gốc X5 rồi gọi build_x5.py
│   ├── build_x5.py          #   dựng 19 feature -> data/raw/x5.parquet
│   ├── make_synthetic.py    #   sinh dữ liệu giả cùng cấu trúc 3 file X5
│   ├── audit.py             #   bước 0: kiểm tra dữ liệu -> research/data_audit.md
│   ├── prepare.py           #   bước 1: chia dữ liệu, tính propensity
│   ├── train.py             #   bước 2: train, chọn mô hình trên validation
│   ├── stability.py         #   bước 3: chia lại 5 lần, đo trên validation (Q7)
│   ├── freeze.py            #   bước 4: khóa protocol
│   ├── evaluate_test.py     #   bước 5: đánh giá trên test (chỉ một lần)
│   ├── budget_analysis.py   #   mở rộng: đường ngân sách + phân tích bổ sung (sau evaluate_test)
│   ├── export_demo.py       #   bước 6: xuất 2.000 khách cho demo
│   └── run_all.py           #   chạy liền các bước
├── app/                     # Model Service: main.py, validation.py, scoring.py, errors.py, settings.py
├── contracts/openapi-model.yaml   # hợp đồng API (không sửa)
├── tools/check_model_contract.py  # kiểm tra service đúng hợp đồng
├── research/                # protocol.md, (sinh ra) data_audit.md, results.md, figures/
├── artifacts/               # (sinh ra) models/, model_meta.json, evaluation_report.json, demo_candidates.csv
├── data/                    # (sinh ra) raw/, processed/
├── tests/                   # pytest
├── requirements.txt, requirements.lock
└── Dockerfile
```

---

## 2. Cài đặt

Cần Python 3.10 trở lên.

```bash
cd model_service
python -m venv .venv
# Windows: .venv\Scripts\activate     |  Mac/Linux: source .venv/bin/activate
pip install -r requirements.lock      # đúng phiên bản Docker dùng để nạp mô hình (scikit-learn 1.7.2...)
pip install pytest
```

Phải train bằng **đúng phiên bản trong `requirements.lock`**, vì mô hình lưu bằng joblib chỉ nạp được bằng cùng phiên bản
scikit-learn; Docker cài theo đúng file này.

---

## 3. Chạy thử nhanh trên dữ liệu giả (khoảng 1 phút)

```bash
python scripts/run_all.py --config config.synthetic.yaml --synthetic
```

Kết quả có nhãn **MOCK**, ghi vào các thư mục `*_synthetic` riêng, **không dùng cho báo cáo**.

---

## 4. Chạy trên dữ liệu thật X5

```bash
# Tải 3 file (uplift_train, clients, purchases ~1 GB nén) và dựng 19 feature -> data/raw/x5.parquet
# Thử lần lượt: bản lưu của scikit-uplift -> HuggingFace (cần pip install huggingface_hub)
# Nếu cả hai hỏng: tải tay ở https://ods.ai/competitions/x5-retailhero-uplift-modeling/data,
#   giải nén vào data/raw/x5/ rồi chạy: python scripts/download_x5.py --skip-download
python scripts/download_x5.py

# Chạy hết một mạch (protocol đã chốt sẵn, không cần điền gì)
python scripts/run_all.py
```

`run_all` chạy lần lượt: audit → prepare → train → stability → freeze → evaluate_test (chỉ một lần) → budget_analysis (mở rộng) → export_demo.
Muốn chạy từng bước thì dùng `python scripts/<bước>.py`.

**Kết quả sinh ra:**

| File | Dùng cho |
|---|---|
| `data/raw/x5_build.json` | Thống kê lúc dựng feature (ngày tham chiếu, số khách chưa mua, số dòng bị coi là thiếu) |
| `research/data_audit.md` | Phần Dữ liệu của báo cáo |
| `artifacts/model_meta.json`, `artifacts/models/*.joblib` | Model Service nạp khi khởi động |
| `artifacts/evaluation_report.json` | API `/v1/evaluation` (Backend chuyển cho Frontend) |
| `research/results.md`, `research/figures/*.png` | Bảng và biểu đồ cho báo cáo, slide |
| `artifacts/demo_candidates.csv` | File khách hàng để demo trên web app |

Chạy xong thì **commit thư mục `artifacts/`** (khoảng 2 MB) và `research/` để app và báo cáo dùng được.

**Cơ chế bảo vệ kết quả:**
- `evaluate_test.py` từ chối chạy nếu chưa khóa protocol, nếu `research/protocol.md` hay `config.yaml` bị sửa sau khi khóa,
  hoặc nếu test đã được đánh giá rồi.
- `train.py` từ chối train lại sau khi đã khóa.

**Tài nguyên** (đo trên dữ liệu giả cỡ 15 triệu dòng purchases, 200 nghìn khách, máy 2 CPU): dựng feature 26 giây,
RAM tối đa ~1,1 GB; train 26 giây; stability 27 giây; evaluate 6 giây. Với X5 thật (45,8 triệu dòng purchases),
dựng feature ước tính 1–3 phút; toàn bộ dưới 10 phút, chưa kể thời gian tải.

---

## 4b. Phần mở rộng: đường ngân sách và phân tích bổ sung

`python scripts/budget_analysis.py` (đã nằm trong `run_all.py`; với kết quả cũ thì chạy riêng lệnh này, không cần train lại):

- **Đường ngân sách** (`budget_curves`, trên cả validation và test): với mỗi mức tặng 0–100% khách, số suất N, số khách mua tăng thêm I
  và số khách mua ước tính khi nhóm được chọn được can thiệp P (IPW), kèm phương sai/hiệp phương sai của I, N, P từ paired Poisson bootstrap, và của chênh lệch cùng K so với Response.
  Trang Tối ưu ngân sách dùng: lợi nhuận tăng thêm ròng = m·I − c·N − d·P; d là chi phí giảm giá bình quân giả định trên mỗi khách mua được can thiệp (không quan sát việc đổi mã). Báo cáo phiên bản phương sai 2 cần sinh lại bằng lệnh trên. Chọn K trên validation, kể cả K=0; test chỉ đánh giá lại, phân tích hậu nghiệm.
- **Phân tích bổ sung** (`supplementary_analysis`): Incremental@K ước lượng bằng chênh lệch tỷ lệ mua trong nhóm được chọn (Hajek),
  ít nhiễu hơn IPW khi tỷ lệ mua cao. Làm **sau khi xem test**, không thay đổi kết luận chính thức.
- Kết quả cũng ghi vào `research/budget_analysis.md`.
- Kiểm chứng: `pytest tests/test_budget.py` (khớp với Incremental@K chính, các trường hợp hiển nhiên, độ phủ CI) và
  `python tools/check_budget_coverage.py` (mô phỏng dữ liệu giả có đáp án; xem kết quả thực thi, không bảo đảm cho mọi kịch bản).

---

## 5. Feature

19 feature, tính bằng `scripts/build_x5.py`, chỉ từ dữ liệu **trước** chiến dịch. Mô tả đầy đủ trong `config.yaml`
(`columns.feature_descriptions`) và hiện trên web app.

| Nhóm | Feature |
|---|---|
| Hồ sơ | `age`, `gender_f`, `gender_m` |
| Thẻ thành viên | `days_since_issue`, `has_redeemed`, `days_issue_to_redeem` |
| Tần suất, gần đây | `n_transactions`, `n_transactions_30d`, `recency_days`, `tenure_days` |
| Chi tiêu | `total_spend`, `spend_30d`, `avg_check`, `avg_items_per_txn`, `n_stores` |
| Điểm thưởng | `regular_points_received`, `express_points_received`, `regular_points_spent`, `express_points_spent` |

**Chống rò rỉ dữ liệu:** ngày tham chiếu = giao dịch cuối trong `purchases` + 1 ngày; ngày làm thẻ / đổi điểm sau ngày
tham chiếu coi như chưa xảy ra; tuổi < 14 hoặc > 100 (lỗi nhập) để trống. Ô trống được mô hình tự điền bằng trung vị
và thêm cột đánh dấu thiếu.

---

## 6. Chạy Model Service

```bash
python -m uvicorn app.main:app --host 0.0.0.0 --port 8001
```

| Endpoint | Chức năng |
|---|---|
| `GET /health` | `{status, ready, model_version}`; luôn trả 200 |
| `GET /v1/info` | Feature (kèm mô tả), phiên bản, treatment, phương pháp hỗ trợ |
| `POST /v1/predict` | Chấm điểm tối đa 1.000 khách mỗi lần |
| `GET /v1/evaluation` | Báo cáo đánh giá; trả `pending` khi chưa có |

Tài liệu API tương tác: http://localhost:8001/docs

Biến môi trường: `MODEL_ARTIFACT_DIR` (mặc định `artifacts`), `EVALUATION_REPORT_PATH`
(mặc định `artifacts/evaluation_report.json`), `MODEL_CONFIG` (dùng khi chưa có artifact, mặc định `config.yaml`).

---

## 7. Kiểm thử

```bash
python -m pytest -q tests                                          # 23 test
python tools/check_model_contract.py --url http://localhost:8001   # phải 0 FAIL
```

Với dữ liệu giả sẽ có WARN về mock, như vậy là bình thường.

---

## 8. Bàn giao

- **Cho Người 2 (Backend):** URL service (`http://localhost:8001`, trong Docker là `http://model:8001`). Danh sách feature lấy từ `/v1/info`.
- **Cho Người 3 (Frontend, báo cáo):** `artifacts/demo_candidates.csv`, `research/results.md`, `research/figures/`, `research/data_audit.md`.

---

## 9. Ghi chú kỹ thuật

- **Propensity:** e = tỷ lệ T=1 trên train (khoảng 0,5 với X5), hằng số vì dữ liệu RCT.
- **Incremental@K:** tổng `u = T·Y/e − (1−T)·Y/(1−e)` trên các khách được chọn. Uplift chỉ chọn score > 0. Random dùng giá trị kỳ vọng `(k/n)·Σu`, đối chiếu thêm 20 seed.
- **CI 95%:** Poisson bootstrap ghép cặp. Mọi chính sách tính trên cùng trọng số, nên CI của Δ là CI trực tiếp. Nếu giá trị điểm hiếm khi rơi ra ngoài khoảng phân vị, CI được nới ra để chứa nó (chỉ làm rộng, không làm hẹp).
- **Cỡ mẫu:** X5 có ~200 nghìn khách có nhãn, test ~40 nghìn, nên CI rộng hơn so với dữ liệu hàng triệu dòng.
