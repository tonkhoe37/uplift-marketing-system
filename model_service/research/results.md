# Kết quả đánh giá — CRITEO-UPLIFT-v2.1

## 1. Thiết lập

- Model version: `criteo-s-lr-20261125`; tập đánh giá: **test** (2,795,919 dòng); protocol khóa trước khi mở test: True
- Treatment: Được nhắm quảng cáo (treatment=1) so với không (treatment=0) (đã xác minh: True)
- Outcome: `conversion`; propensity e = 0.8500
- Ước lượng: IPW; CI 95%: paired bootstrap 1000 lần
- K chính: 20%; lưới K: [10, 20, 30, 50]

## 2. Thẻ chất lượng

| Mã | Kiểm tra | Kết quả | Giá trị | Ngưỡng |
|---|---|---|---|---|
| Q1 | Ngẫu nhiên hóa hợp lệ (cân bằng T/C) | ✔ Đạt | 0.0485 | max \|SMD\| < 0.1 |
| Q2 | Can thiệp có tác động trung bình (ATE) | ✔ Đạt | 0.001151 | cận dưới CI 95% của ATE > 0 |
| Q3 | Response model học được tín hiệu | ✔ Đạt | 0.9543 | AUC >= 0.60 |
| Q4 | Uplift xếp hạng đúng hướng (calibration theo decile) | ✔ Đạt | bin1=0.00816, bin10=0.00036, spearman=0.576 | observed(bin1) > observed(bin10) và Spearman > 0 |
| Q5 | AUUC Uplift > AUUC Random | ✔ Đạt | 2948.6785 | > AUUC Random = 1608.8142 |
| Q6 | Giả thuyết chính: Δ Incremental@20% (Uplift − Response) > 0 | ✘ Không đạt | -183.1362 | cận dưới CI 95% > 0 (CI: [-295.7149, -52.5379]) |
| Q7 | Ổn định qua 5 lần chia lại train/validation | ✘ Không đạt | 1/5 | >= 4/5 lần Δ > 0 (đo trên validation) |

## 3. Incremental@K và chênh lệch (CI 95%)

| Chính sách | K | Số được chọn | Incremental@K [CI] | Δ vs Random [CI] | Δ vs Response [CI] |
|---|---|---|---|---|---|
| Random | 10% | 279,592 | 321.76 [278.55; 359.68] | — | — |
| Random | 20% **(K chính)** | 559,184 | 643.53 [557.09; 719.37] | — | — |
| Random | 30% | 838,776 | 965.29 [835.64; 1079.05] | — | — |
| Random | 50% | 1,397,960 | 1608.81 [1392.72; 1798.42] | — | — |
| Response | 10% | 279,592 | 3033.32 [2646.60; 3398.19] | 2711.55 [2359.47; 3041.29] | — |
| Response | 20% **(K chính)** | 559,184 | 3121.16 [2711.58; 3497.32] | 2477.63 [2154.86; 2783.94] | — |
| Response | 30% | 838,776 | 3131.75 [2713.69; 3513.37] | 2166.46 [1875.19; 2443.68] | — |
| Response | 50% | 1,397,960 | 3189.78 [2767.35; 3582.41] | 1580.97 [1373.48; 1782.94] | — |
| Uplift S-Learner | 10% | 279,592 | 2800.77 [2435.27; 3156.63] | 2479.01 [2146.72; 2803.15] | -232.55 [-361.22; -90.14] |
| Uplift S-Learner | 20% **(K chính)** | 559,184 | 2938.02 [2540.33; 3310.62] | 2294.50 [1979.76; 2588.40] | -183.14 [-295.71; -52.54] |
| Uplift S-Learner | 30% | 838,776 | 3010.57 [2625.79; 3382.73] | 2045.28 [1770.99; 2311.15] | -121.18 [-236.48; -10.53] |
| Uplift S-Learner | 50% | 1,397,960 | 3067.04 [2677.20; 3433.33] | 1458.23 [1256.24; 1654.17] | -122.74 [-229.42; -19.21] |
| Uplift T-Learner | 10% | 279,592 | 2927.83 [2541.41; 3294.50] | 2606.06 [2261.02; 2936.89] | -105.49 [-209.80; 9.47] |
| Uplift T-Learner | 20% **(K chính)** | 559,184 | 3043.90 [2635.28; 3427.61] | 2400.38 [2072.90; 2713.52] | -77.25 [-167.86; 4.34] |
| Uplift T-Learner | 30% | 838,776 | 3114.49 [2716.40; 3491.14] | 2149.20 [1868.68; 2420.97] | -17.25 [-94.52; 62.75] |
| Uplift T-Learner | 50% | 1,397,960 | 3095.67 [2681.94; 3473.42] | 1486.85 [1273.29; 1680.78] | -94.12 [-158.43; -33.72] |

| Chính sách | AUUC |
|---|---|
| Random | 1608.8142 |
| Response | 3071.2659 |
| Uplift S-Learner | 2948.6785 |
| Uplift T-Learner | 3011.4818 |

![qini.png](figures/qini.png)
![delta_ci.png](figures/delta_ci.png)
![calibration_s_learner.png](figures/calibration_s_learner.png)
![calibration_t_learner.png](figures/calibration_t_learner.png)

## 4. Kiểm tra dữ liệu

- Treatment: 2,376,531 dòng; control: 419,388 dòng; tỷ lệ treatment 0.8500
- max |SMD| = 0.0485; số feature |SMD| > 0,1: 0
- ATE = 0.001151 (CI95 [0.001000; 0.001302])
- AUC của Response model (nhóm T=1): 0.9543

## 5. Độ ổn định và Random nhiều seed

- Random (K=20%, 20 lần): Δ>0 so với Random None, so với Response None. Random chạy 20 seed trên tập test: K=10%: TB 301.43, min 150.19, max 433.72 (kỳ vọng 321.76); K=20%: TB 611.68, min 474.90, max 756.07 (kỳ vọng 643.53); K=30%: TB 949.50, min 795.29, max 1152.15 (kỳ vọng 965.29); K=50%: TB 1609.28, min 1380.38, max 1757.25 (kỳ vọng 1608.81)
- Response (K=20%, 5 lần): Δ>0 so với Random 5, so với Response None. Chia lại train/validation, đo trên validation. Đếm số lần Δ > 0, không đồng nghĩa có ý nghĩa thống kê.
- Uplift S-Learner (K=20%, 5 lần): Δ>0 so với Random 5, so với Response 1. Chia lại train/validation, đo trên validation.
- Uplift T-Learner (K=20%, 5 lần): Δ>0 so với Random 5, so với Response 2. Chia lại train/validation, đo trên validation.

## 6. Phân tích phụ: outcome thứ hai (visit)

Dùng cùng điểm số của các mô hình (huấn luyện cho conversion), đo trên outcome visit. Chỉ để tham khảo, không thuộc kết luận chính.

- ATE (visit) = 0.01023 (CI95 [0.00959; 0.01088])

| K | Random | Response | Uplift S | Uplift T |
|---|---|---|---|---|
| 10% | 2861.3 | 24113.1 | 22639.0 | 23542.5 |
| 20% | 5722.5 | 26760.8 | 25738.1 | 26230.3 |
| 30% | 8583.8 | 27436.5 | 27030.3 | 27393.8 |
| 50% | 14306.3 | 28157.7 | 27692.6 | 28087.5 |

## 7. Kết luận

**Mức kết luận: `no_improvement`**

Tại K = 20%, Uplift (s_learner) tạo thêm ước lượng 2938.02 chuyển đổi; Δ so với Response = -183.14 (CI95 [-295.71, -52.54]), Δ so với Random = 2294.50 (CI95 [1979.76, 2588.40]). Uplift không tốt hơn Response tại K chính.

**Giới hạn:**

- Feature ẩn danh nên không diễn giải được ý nghĩa nghiệp vụ của từng biến.
- Không có dữ liệu chi phí nên không tính ROI hay lợi nhuận ròng.
- Kết quả là đánh giá offline trên dữ liệu thử nghiệm; chỉ có giá trị trong bối cảnh dataset.
- Treatment là việc được chỉ định can thiệp, nên hiệu ứng đo được là ITT.

## 8. Thời gian chạy

| Chính sách | Train (giây) | Chấm 1.000 dòng (ms) | Ghi chú |
|---|---|---|---|
| Random | — | 2.42 | Không cần train. |
| Response | 8.78 | 2.76 | Mô hình nền hgb {'learning_rate': 0.05, 'max_leaf_nodes': 63, 'max_iter': 300} |
| Uplift S-Learner | 6.72 | 0.93 | Mô hình nền lr {'C': 1.0} |
| Uplift T-Learner | 3.56 | 0.61 | Mô hình nền lr {'C': 0.1} |

Môi trường: Windows AMD64, 12 CPU, Python 3.13.14
