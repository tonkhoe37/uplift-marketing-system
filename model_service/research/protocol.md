# PROTOCOL NGHIÊN CỨU — khóa trước khi mở tập test

> Điền các ô `……` sau khi chạy `audit.py`, `prepare.py`, `train.py`, `stability.py`; rồi chạy `freeze.py`.
> Sau khi khóa, **không sửa file này** (evaluate_test.py sẽ từ chối chạy nếu hash thay đổi).

## 1. Dữ liệu
- Dataset: Criteo Uplift Prediction Dataset v2.1 (Criteo AI Lab).
- Lý do dùng: đề cương chọn MT-LIFT, nhưng tại thời điểm thực hiện link Baidu đã bị hủy và Google Drive yêu cầu
  xin quyền, nên nhóm chuyển sang dữ liệu dự phòng là Criteo (RCT, treatment/control rõ ràng).
- Số dòng: …… (theo research/data_audit.md)
- Treatment: cột `treatment` (1 = được nhắm quảng cáo, 0 = control). Không dùng `exposure` vì không được gán ngẫu nhiên.
- Outcome chính: `conversion`. Outcome phụ (chỉ tham khảo): `visit`.
- Feature: `f0`–`f11` (ẩn danh). Không dùng `treatment`, `exposure`, `visit`, `conversion` làm feature.
- Propensity e = P(T=1) trên train = …… (artifacts/split_meta.json)

## 2. Chia dữ liệu
- Seed 2026. Test: 20% toàn bộ dữ liệu, phân tầng theo (T, Y). Không lấy mẫu tập test.
- Validation: 20% phần còn lại, phân tầng theo (T, Y). Train: phần còn lại, lấy mẫu tối đa 2.000.000 dòng.
- Kích thước: train ……, validation ……, test ……

## 3. Tiền xử lý
- SimpleImputer(median, add_indicator=True) + StandardScaler (cho Logistic Regression); chỉ fit trên train.

## 4. Mô hình và cách chọn
- Random: công thức sha256(seed:customer_id), không train.
- Response: P(Y=1 | X) học trên nhóm T=1.
- S-Learner (LR có tương tác T·X; HGB) và T-Learner (LR; HGB).
- Lưới: LR C ∈ {0.1, 1.0}; HGB learning_rate ∈ {0.05, 0.1} × max_leaf_nodes ∈ {31, 63}, max_iter 300.
- Response chọn theo AUC trên validation; S và T chọn theo Incremental@20% trên validation.
- default_variant = variant có Incremental@20% lớn hơn trên validation. Kết quả chọn: ……

## 5. Đánh giá
- IPW: u = T·Y/e − (1−T)·Y/(1−e). Incremental@K = Σ u trên các khách được chọn; Uplift chỉ chọn score > 0.
- K chính 20%; lưới K 10, 20, 30, 50; k = max(1, ceil(n·pct/100)).
- Random: giá trị kỳ vọng (k/n)·Σu; đối chiếu thêm 20 seed.
- CI 95%: paired (Poisson) bootstrap 1.000 lần, đơn vị là từng dòng.
- Qini cộng dồn không trừ baseline (bước 5%); AUUC hình thang; calibration 10 nhóm.
- Ổn định: 5 lần chia lại train/validation (seed 2026–2030), đo trên validation.

## 6. Giả thuyết và tiêu chí kết luận
- H1: tại K = 20% trên test, Δ = Incremental(Uplift default) − Incremental(Response) > 0 với cận dưới CI 95% > 0.
- evidence: H1 đạt, Δ so với Random tại 20% có cận dưới CI > 0, và ổn định ≥ 4/5 lần.
- no_improvement: giá trị điểm của Δ so với Response ≤ 0. insufficient: các trường hợp còn lại.

## 7. Thay đổi so với kế hoạch (nếu có)
- ……
