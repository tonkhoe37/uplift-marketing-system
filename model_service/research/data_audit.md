# Kiểm tra dữ liệu — CRITEO-UPLIFT-v2.1

## 1. Tổng quan

- File: `data\raw\criteo.parquet`
- Số dòng: **13,979,592**
- Các cột: f0, f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, f11, treatment, conversion, visit, exposure
- Feature dùng cho mô hình (12): f0, f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, f11
- Cột không được dùng làm feature: treatment, exposure, visit, conversion

## 2. Treatment / control

- Các giá trị trong cột `treatment`: [0, 1]
- Treatment = `1`, control = `0`. Căn cứ: Tài liệu Criteo: treatment 1 = treated, 0 = control
- Đã xác minh: **True**

## 3. Thống kê theo nhóm

| Nhóm | Số dòng | Tỷ trọng | conversion | visit |
|---|---|---|---|---|
| Treatment (T=1) | 11,882,655 | 85.000% | 0.309% | 4.854% |
| Control (T=0) | 2,096,937 | 15.000% | 0.194% | 3.820% |
| Tất cả | 13,979,592 | 100.000% | 0.292% | 4.699% |

## 4. Propensity và hiệu ứng trung bình

- Propensity e = P(T=1) = **0.8500** (hằng số, vì dữ liệu RCT)
- ATE (conversion) = 0.001152 (CI95 [0.001085, 0.001219]); tương đối = 59.4% so với control
- ATE (visit) = 0.010342 (CI95 [0.010056, 0.010629])
- `exposure` (đã thực sự thấy quảng cáo) trong nhóm treatment: 3.604%. Cột này **không** được gán ngẫu nhiên, nên không dùng làm treatment.

## 5. Feature: thiếu dữ liệu và cân bằng T/C

| feature | tỷ lệ thiếu | mean | std | SMD (T vs C) |
|---|---|---|---|---|
| f0 | 0.000% | 19.6203 | 5.3775 | -0.0069 |
| f1 | 0.000% | 10.0700 | 0.1048 | 0.024 |
| f2 | 0.000% | 8.4466 | 0.2993 | -0.0062 |
| f3 | 0.000% | 4.1789 | 1.3366 | -0.0488 |
| f4 | 0.000% | 10.3388 | 0.3433 | 0.008 |
| f5 | 0.000% | 4.0285 | 0.4311 | -0.0306 |
| f6 | 0.000% | -4.1554 | 4.5779 | -0.0404 |
| f7 | 0.000% | 5.1018 | 1.2052 | 0.0213 |
| f8 | 0.000% | 3.9336 | 0.0567 | -0.0224 |
| f9 | 0.000% | 16.0276 | 7.0190 | 0.024 |
| f10 | 0.000% | 5.3334 | 0.1682 | 0.0106 |
| f11 | 0.000% | -0.1710 | 0.0228 | -0.0052 |

- max |SMD| = **0.0488** (đạt ngưỡng < 0,1)
- Số feature có |SMD| > 0,1: 0

## 6. Kiểm tra rò rỉ dữ liệu

- Các cột treatment / outcome / exposure không nằm trong danh sách feature.
- |tương quan| lớn nhất giữa một feature và conversion: 0.3122 (f11). Giá trị gần 1 mới đáng nghi ngờ.

## 7. Kế hoạch tiếp theo

- Chia dữ liệu: test 20%, validation 20% phần còn lại, phân tầng theo (T, Y), seed 2026.
- Lấy mẫu train tối đa 2,000,000 dòng nếu lớn hơn; không lấy mẫu test.
- Outcome chính: `conversion`; outcome phụ (chỉ phân tích thêm): `visit`.
