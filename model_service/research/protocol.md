# PROTOCOL NGHIÊN CỨU — X5 RETAILHERO (khóa trước khi mở tập test)

> Viết trước khi tải dữ liệu X5. Toàn bộ thiết kế đã chốt ở đây; các con số phát sinh khi chạy (số khách, kích thước
> tập, mô hình được chọn) được tự ghi vào các file JSON nêu bên dưới, nên không cần sửa file này trước khi khóa.
> `freeze.py` lưu hash file này; sau khi khóa, **không sửa file này**.

## 0. Chọn dataset (ghi rõ để minh bạch)
- Đề cương chọn MT-LIFT, nhưng link tải chính thức đã bị hủy và bản trên Google Drive phải xin quyền.
- Nhóm thử trước với Criteo Uplift v2.1 (quảng cáo online, 13,9 triệu dòng): Uplift không tốt hơn Response tại
  K = 20% (`no_improvement`). Phân tích cho thấy dữ liệu này không hợp với đề tài: nhóm control chỉ 15%, tỷ lệ chuyển đổi ~0,3%
  (rất ít mẫu để học "không tặng thì có mua không"), feature ẩn danh nên không giải thích được, và bối cảnh là
  quảng cáo chứ không phải ưu đãi khách hàng.
- Nhóm chuyển sang **X5 RetailHero** làm dataset chính thức của đề tài: RCT của chuỗi bán lẻ (đúng bối cảnh
  "phân bổ ưu đãi khách hàng"), treatment/control khoảng 50/50, tỷ lệ mua cao, feature có ý nghĩa nghiệp vụ.
- Quyết định chuyển được đưa ra **sau khi đã thấy kết quả Criteo** và **trước khi tải dữ liệu X5**. Phương pháp,
  lưới tham số, cách chọn mô hình, metric và tiêu chí kết luận giữ nguyên như lần chạy Criteo, không chỉnh theo X5.
  Kết quả X5 được báo cáo đúng như nó ra, kể cả khi không ủng hộ Uplift.

## 1. Dữ liệu
- Dataset: X5 RetailHero Uplift Modeling (X5 Retail Group, cuộc thi RetailHero 2019).
- Dùng `uplift_train` (khách có nhãn), `clients`, `purchases`. Không dùng `uplift_test` (không có nhãn) và `products`.
- Treatment: `treatment_flg` (1 = được liên lạc gửi ưu đãi, 0 = không). Outcome: `target` (1 = có mua).
- Feature (19, tự tính bằng `scripts/build_x5.py`, chỉ từ dữ liệu TRƯỚC chiến dịch):
  tuổi, giới tính, thời gian làm thẻ, đã đổi điểm chưa, số lần mua, tiền chi, chi tiêu 30 ngày cuối,
  giá trị trung bình mỗi lần mua, số ngày từ lần mua gần nhất, số cửa hàng, điểm thưởng nhận/tiêu.
- Chống rò rỉ: ngày tham chiếu = giao dịch cuối trong `purchases` + 1 ngày; ngày làm thẻ / đổi điểm sau ngày
  tham chiếu coi như chưa xảy ra; tuổi < 14 hoặc > 100 để trống. Danh sách feature chốt trước khi xem dữ liệu.
- Số khách có nhãn, ngày tham chiếu, số dòng bị coi là thiếu: ghi trong `data/raw/x5_build.json` và `research/data_audit.md`.
- Propensity e = P(T=1) trên train: ghi trong `artifacts/split_meta.json`.

## 2. Chia dữ liệu
- Seed 2026. Test: 20% toàn bộ, phân tầng theo (T, Y). Validation: 20% phần còn lại. Train: phần còn lại (không lấy mẫu).
- Kích thước các tập: ghi trong `artifacts/split_meta.json`.

## 3. Tiền xử lý
- SimpleImputer(median, add_indicator=True) + StandardScaler (cho Logistic Regression); chỉ fit trên train.

## 4. Mô hình và cách chọn
- Random: sha256(seed:customer_id), không train.
- Response: P(Y=1 | X) học trên nhóm T=1.
- S-Learner (LR có tương tác T·X; HGB) và T-Learner (LR; HGB).
- Lưới: LR C ∈ {0.1, 1.0}; HGB learning_rate ∈ {0.05, 0.1} × max_leaf_nodes ∈ {31, 63}, max_iter 300.
- Response chọn theo AUC trên validation; S và T chọn theo Incremental@20% trên validation.
- default_variant = variant có Incremental@20% lớn hơn trên validation. Kết quả chọn: ghi trong `artifacts/model_meta.json` và `artifacts/freeze.json`.

## 5. Đánh giá
- IPW: u = T·Y/e − (1−T)·Y/(1−e). Incremental@K = Σ u trên các khách được chọn; Uplift chỉ chọn score > 0.
- K chính 20%; lưới K 10, 20, 30, 50; k = max(1, ceil(n·pct/100)).
- Random: giá trị kỳ vọng (k/n)·Σu; đối chiếu thêm 20 seed.
- CI 95%: paired (Poisson) bootstrap 1.000 lần, đơn vị là từng khách.
- Qini cộng dồn không trừ baseline (bước 5%); AUUC hình thang; calibration 10 nhóm.
- Ổn định: 5 lần chia lại train/validation (seed 2026–2030), đo trên validation.

## 6. Giả thuyết và tiêu chí kết luận
- H1: tại K = 20% trên test, Δ = Incremental(Uplift default) − Incremental(Response) > 0 với cận dưới CI 95% > 0.
- evidence: H1 đạt, Δ so với Random tại 20% có cận dưới CI > 0, và ổn định ≥ 4/5 lần.
- no_improvement: giá trị điểm của Δ so với Response ≤ 0. insufficient: các trường hợp còn lại.
- Lưu ý cỡ mẫu: test chỉ khoảng 40 nghìn khách, nên CI khá rộng; kết quả `insufficient`
  là khả năng có thật và sẽ được báo cáo đúng như vậy.

## 7. Thay đổi so với kế hoạch
- Không có tại thời điểm khóa. Mọi thay đổi sau khi khóa phải ghi vào báo cáo, không sửa file này.
