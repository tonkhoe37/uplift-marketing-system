# Kết quả đánh giá — X5-RETAILHERO-UPLIFT

## 1. Thiết lập

- Model version: `x5-s-hgb-20261129`; tập đánh giá: **test** (40,008 dòng); protocol khóa trước khi mở test: True
- Treatment: Được liên lạc gửi ưu đãi (treatment_flg=1) so với không (treatment_flg=0) (đã xác minh: True)
- Outcome: `target`; propensity e = 0.4998
- Ước lượng: IPW; CI 95%: paired bootstrap 1000 lần
- K chính: 20%; lưới K: [10, 20, 30, 50]

## 2. Thẻ chất lượng

| Mã | Kiểm tra | Kết quả | Giá trị | Ngưỡng |
|---|---|---|---|---|
| Q1 | Ngẫu nhiên hóa hợp lệ (cân bằng T/C) | ✔ Đạt | 0.0212 | max \|SMD\| < 0.1 |
| Q2 | Can thiệp có tác động trung bình (ATE) | ✔ Đạt | 0.033239 | cận dưới CI 95% của ATE > 0 |
| Q3 | Response model học được tín hiệu | ✔ Đạt | 0.7715 | AUC >= 0.60 |
| Q4 | Uplift xếp hạng đúng hướng (calibration theo decile) | ✔ Đạt | bin1=0.11222, bin10=0.01473, spearman=0.370 | observed(bin1) > observed(bin10) và Spearman > 0 |
| Q5 | AUUC Uplift > AUUC Random | ✔ Đạt | 857.0689 | > AUUC Random = 664.5057 |
| Q6 | Giả thuyết chính: Δ Incremental@20% (Uplift − Response) > 0 | ✘ Không đạt | 399.4549 | cận dưới CI 95% > 0 (CI: [-50.5789, 771.6354]) |
| Q7 | Ổn định qua 5 lần chia lại train/validation | ✔ Đạt | 5/5 | >= 4/5 lần Δ > 0 (đo trên validation) |

## 3. Incremental@K và chênh lệch (CI 95%)

| Chính sách | K | Số được chọn | Incremental@K [CI] | Δ vs Random [CI] | Δ vs Response [CI] |
|---|---|---|---|---|---|
| Random | 10% | 4,001 | 132.91 [70.09; 190.90] | — | — |
| Random | 20% **(K chính)** | 8,002 | 265.81 [140.19; 381.79] | — | — |
| Random | 30% | 12,003 | 398.72 [210.28; 572.69] | — | — |
| Random | 50% | 20,004 | 664.49 [350.45; 954.44] | — | — |
| Response | 10% | 4,001 | 198.92 [-43.20; 438.97] | 66.01 [-163.29; 286.51] | — |
| Response | 20% **(K chính)** | 8,002 | 249.64 [-86.46; 579.82] | -16.17 [-292.22; 283.44] | — |
| Response | 30% | 12,003 | 240.12 [-143.88; 646.33] | -158.60 [-444.68; 162.48] | — |
| Response | 50% | 20,004 | 650.38 [166.31; 1144.53] | -14.11 [-321.29; 300.86] | — |
| Uplift S-Learner | 10% | 4,001 | 445.53 [283.56; 631.59] | 312.63 [156.21; 489.47] | 246.61 [-49.44; 560.68] |
| Uplift S-Learner | 20% **(K chính)** | 8,002 | 649.10 [375.01; 865.16] | 383.29 [131.17; 582.91] | 399.45 [-50.58; 771.64] |
| Uplift S-Learner | 30% | 12,003 | 586.74 [256.63; 874.77] | 188.02 [-93.14; 433.03] | 346.62 [-157.33; 800.70] |
| Uplift S-Learner | 50% | 20,004 | 908.11 [503.82; 1306.24] | 243.62 [-77.41; 559.67] | 257.73 [-262.51; 769.97] |
| Uplift T-Learner | 10% | 4,001 | 383.57 [191.58; 559.69] | 250.66 [75.21; 423.69] | 184.65 [-127.38; 480.60] |
| Uplift T-Learner | 20% **(K chính)** | 8,002 | 507.21 [253.11; 771.19] | 241.40 [25.79; 489.05] | 257.57 [-132.53; 663.98] |
| Uplift T-Learner | 30% | 12,003 | 534.84 [206.91; 827.03] | 136.12 [-136.85; 386.90] | 294.72 [-197.50; 731.09] |
| Uplift T-Learner | 50% | 20,004 | 974.25 [566.32; 1386.48] | 309.76 [-4.33; 599.81] | 323.87 [-210.28; 802.01] |

| Chính sách | AUUC |
|---|---|
| Random | 664.5057 |
| Response | 640.5905 |
| Uplift S-Learner | 857.0689 |
| Uplift T-Learner | 878.6398 |

![qini.png](figures/qini.png)
![delta_ci.png](figures/delta_ci.png)
![calibration_s_learner.png](figures/calibration_s_learner.png)
![calibration_t_learner.png](figures/calibration_t_learner.png)

## 4. Kiểm tra dữ liệu

- Treatment: 19,996 dòng; control: 20,012 dòng; tỷ lệ treatment 0.4998
- max |SMD| = 0.0212; số feature |SMD| > 0,1: 0
- ATE = 0.033239 (CI95 [0.023732; 0.042747])
- AUC của Response model (nhóm T=1): 0.7715

## 5. Độ ổn định và Random nhiều seed

- Random (K=20%, 20 lần): Δ>0 so với Random None, so với Response None. Random chạy 20 seed trên tập test: K=10%: TB 136.51, min 3.92, max 289.90 (kỳ vọng 132.91); K=20%: TB 306.40, min 69.78, max 465.79 (kỳ vọng 265.81); K=30%: TB 430.09, min 173.67, max 617.68 (kỳ vọng 398.72); K=50%: TB 688.59, min 463.45, max 1009.45 (kỳ vọng 664.49)
- Response (K=20%, 5 lần): Δ>0 so với Random 0, so với Response None. Chia lại train/validation, đo trên validation. Đếm số lần Δ > 0, không đồng nghĩa có ý nghĩa thống kê.
- Uplift S-Learner (K=20%, 5 lần): Δ>0 so với Random 5, so với Response 5. Chia lại train/validation, đo trên validation.
- Uplift T-Learner (K=20%, 5 lần): Δ>0 so với Random 5, so với Response 5. Chia lại train/validation, đo trên validation.

## 6b. Chân dung khách được chọn (K = 20%)

| Nhóm | Số khách | Không tặng vẫn mua | Được tặng thì mua | Tăng thêm (điểm %) | CI 95% |
|---|---|---|---|---|---|
| Tất cả khách | 40,008 | 60.3% | 63.7% | +3.3 | [+2.4; +4.3] |
| Response chọn (top 20%) | 8,002 | 91.3% | 92.9% | +1.7 | [+0.5; +2.9] |
| Uplift chọn (top 20%) | 8,002 | 46.4% | 54.7% | +8.3 | [+6.1; +10.5] |

Feature khác biệt nhất ở nhóm Uplift chọn (trung bình; lệch chuẩn hóa so với tất cả khách):

| Feature | TB tất cả | TB Response chọn | TB Uplift chọn | Lệch Response | Lệch Uplift |
|---|---|---|---|---|---|
| Số lần mua trong 30 ngày cuối | 6.11 | 14.00 | 3.03 | +1.41 | -0.55 |
| Số lần mua (giao dịch) trong lịch sử trước chiến dịch | 20.06 | 44.63 | 10.88 | +1.39 | -0.52 |
| Tuổi khách (tuổi lỗi nhập < 14 hoặc > 100 để trống) | 46.39 | 48.52 | 53.90 | +0.13 | +0.47 |
| Tổng tiền đã chi (rúp) | 8572.02 | 16068.79 | 4470.74 | +0.85 | -0.46 |
| Tiền đã chi trong 30 ngày cuối (rúp) | 2635.93 | 5134.20 | 1245.83 | +0.83 | -0.46 |
| Số ngày từ lúc làm thẻ thành viên tới ngày tham chiếu | 433.74 | 469.42 | 345.59 | +0.17 | -0.43 |
| Tổng điểm thưởng thường đã nhận | 78.08 | 137.98 | 42.90 | +0.61 | -0.36 |
| Tổng điểm thưởng khuyến mãi đã tiêu | 6.54 | 7.25 | 12.38 | +0.04 | +0.35 |

Đây là mô tả nhóm được chọn, không phải hiệu ứng nhân quả của từng feature.

## 7. Kết luận

**Mức kết luận: `insufficient`**

Tại K = 20%, Uplift (s_learner) tạo thêm ước lượng 649.10 lượt mua tăng thêm; Δ so với Response = 399.45 (CI95 [-50.58, 771.64]), Δ so với Random = 383.29 (CI95 [131.17, 582.91]). Chưa đủ bằng chứng để kết luận Uplift tốt hơn (CI chứa 0 hoặc chưa ổn định).

**Giới hạn:**

- Không có dữ liệu chi phí ưu đãi nên không tính ROI hay lợi nhuận ròng.
- Kết quả là đánh giá offline trên một chiến dịch của một chuỗi bán lẻ; chỉ có giá trị trong bối cảnh dataset.
- Treatment là việc được chỉ định liên lạc, nên hiệu ứng đo được là ITT (không biết khách có đọc tin hay không).
- Feature được nhóm tự tính từ lịch sử mua; cách tính khác có thể cho kết quả khác.

## 8. Thời gian chạy

| Chính sách | Train (giây) | Chấm 1.000 dòng (ms) | Ghi chú |
|---|---|---|---|
| Random | — | 1.57 | Không cần train. |
| Response | 2.61 | 3.88 | Mô hình nền hgb {'learning_rate': 0.05, 'max_leaf_nodes': 31, 'max_iter': 300} |
| Uplift S-Learner | 1.47 | 7.59 | Mô hình nền hgb {'learning_rate': 0.05, 'max_leaf_nodes': 31, 'max_iter': 300} |
| Uplift T-Learner | 0.32 | 0.79 | Mô hình nền lr {'C': 0.1} |

Môi trường: Windows AMD64, 12 CPU, Python 3.11.9
