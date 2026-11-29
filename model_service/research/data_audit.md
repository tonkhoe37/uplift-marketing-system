# Kiểm tra dữ liệu — X5-RETAILHERO-UPLIFT

## 1. Tổng quan

- File: `data\raw\x5.parquet`
- Số dòng: **200,039**
- Các cột: client_id, age, gender_f, gender_m, days_since_issue, has_redeemed, days_issue_to_redeem, n_transactions, n_transactions_30d, total_spend, spend_30d, avg_check, recency_days, tenure_days, n_stores, avg_items_per_txn, regular_points_received, express_points_received, regular_points_spent, express_points_spent, treatment_flg, target
- Feature dùng cho mô hình (19): age, gender_f, gender_m, days_since_issue, has_redeemed, days_issue_to_redeem, n_transactions, n_transactions_30d, total_spend, spend_30d, avg_check, recency_days, tenure_days, n_stores, avg_items_per_txn, regular_points_received, express_points_received, regular_points_spent, express_points_spent
- Cột không được dùng làm feature: client_id, treatment_flg, target

## 2. Treatment / control

- Các giá trị trong cột `treatment_flg`: [0, 1]
- Treatment = `1`, control = `0`. Căn cứ: Mô tả dữ liệu RetailHero (ods.ai) và scikit-uplift: treatment_flg = có thực hiện liên lạc, target = khách có mua
- Đã xác minh: **True**

## 3. Thống kê theo nhóm

| Nhóm | Số dòng | Tỷ trọng | target |
|---|---|---|---|
| Treatment (T=1) | 99,981 | 49.981% | 63.651% |
| Control (T=0) | 100,058 | 50.019% | 60.328% |
| Tất cả | 200,039 | 100.000% | 61.989% |

## 4. Propensity và hiệu ứng trung bình

- Propensity e = P(T=1) = **0.4998** (hằng số, vì dữ liệu RCT)
- ATE (target) = 0.033231 (CI95 [0.028979, 0.037483]); tương đối = 5.5% so với control

## 5. Feature: thiếu dữ liệu và cân bằng T/C

| feature | tỷ lệ thiếu | mean | std | SMD (T vs C) |
|---|---|---|---|---|
| age | 0.441% | 46.4213 | 15.8752 | 0.0054 |
| gender_f | 0.000% | 0.3684 | 0.4824 | 0.0032 |
| gender_m | 0.000% | 0.1675 | 0.3734 | -0.0013 |
| days_since_issue | 0.000% | 433.5866 | 203.6462 | 0.0086 |
| has_redeemed | 0.000% | 0.7993 | 0.4005 | 0.0069 |
| days_issue_to_redeem | 20.069% | 161.3836 | 134.7523 | 0.0054 |
| n_transactions | 0.000% | 20.1208 | 17.7320 | 0.0073 |
| n_transactions_30d | 0.000% | 6.1146 | 5.5531 | 0.0041 |
| total_spend | 0.000% | 8597.4792 | 8914.4951 | 0.0063 |
| spend_30d | 0.000% | 2631.8536 | 2947.1094 | 0.0025 |
| avg_check | 0.000% | 495.7827 | 374.5466 | 0.0055 |
| recency_days | 0.000% | 6.3148 | 5.6738 | -0.0002 |
| tenure_days | 0.000% | 97.7553 | 26.9949 | 0.0086 |
| n_stores | 0.000% | 2.9207 | 2.0052 | 0.0033 |
| avg_items_per_txn | 0.000% | 6.3424 | 3.6775 | 0.0041 |
| regular_points_received | 0.000% | 78.0224 | 98.5816 | 0.004 |
| express_points_received | 0.000% | 0.7967 | 7.6556 | 0.0034 |
| regular_points_spent | 0.000% | 73.3971 | 132.5163 | 0.0017 |
| express_points_spent | 0.000% | 6.4543 | 16.3060 | 0.0016 |

- max |SMD| = **0.0086** (đạt ngưỡng < 0,1)
- Số feature có |SMD| > 0,1: 0

## 6. Kiểm tra rò rỉ dữ liệu

- Các cột client_id, treatment_flg, target không nằm trong danh sách feature.
- |tương quan| lớn nhất giữa một feature và target: 0.3566 (n_transactions). Giá trị gần 1 mới đáng nghi ngờ.

## 7. Kế hoạch tiếp theo

- Chia dữ liệu: test 20%, validation 20% phần còn lại, phân tầng theo (T, Y), seed 2026.
- Lấy mẫu train tối đa 2,000,000 dòng nếu lớn hơn; không lấy mẫu test.
- Outcome chính: `target`; outcome phụ (chỉ phân tích thêm): `None`.
