# Phân tích mở rộng (sau khi đánh giá test)

> Không thay đổi kết luận chính thức trong `results.md`. Dùng đúng các mô hình đã khóa.

## 1. Phân tích bổ sung: ước lượng bằng chênh lệch tỷ lệ mua trong nhóm được chọn

| Chính sách | K | Khách mua tăng thêm [CI 95%] | Δ so với Response [CI 95%] |
|---|---|---|---|
| response | 10% | 64.5 [9.1; 110.1] | — |
| response | 20% | 133.5 [36.4; 218.7] | — |
| response | 30% | 265.6 [125.4; 400.2] | — |
| response | 50% | 515.1 [277.8; 714.8] | — |
| uplift s_learner | 10% | 449.0 [326.3; 578.3] | +384.5 [+260.3; +535.3] |
| uplift s_learner | 20% | 666.2 [471.4; 826.5] | +532.7 [+323.2; +724.0] |
| uplift s_learner | 30% | 644.9 [420.5; 842.5] | +379.3 [+134.6; +601.0] |
| uplift s_learner | 50% | 819.5 [529.3; 1083.1] | +304.4 [+11.0; +589.8] |
| uplift t_learner | 10% | 356.4 [220.2; 480.1] | +291.9 [+163.0; +426.2] |
| uplift t_learner | 20% | 571.1 [405.5; 761.7] | +437.6 [+252.8; +646.9] |
| uplift t_learner | 30% | 600.6 [395.8; 816.9] | +335.0 [+110.0; +564.0] |
| uplift t_learner | 50% | 1052.2 [780.0; 1315.6] | +537.1 [+244.0; +821.0] |

## 2. Đường ngân sách trên test (trích một số mức K)

Lợi nhuận(K) = m × số khách mua tăng thêm − c × số suất − d × số khách mua của nhóm được tặng (m, c, d do người dùng nhập trên trang Tối ưu ngân sách).

| Chính sách | K | Số suất | Khách mua tăng thêm | Số khách mua khi được tặng |
|---|---|---|---|---|
| random | 5% | 2,001 | 66.5 | 1273.7 |
| random | 10% | 4,001 | 132.9 | 2546.7 |
| random | 20% | 8,002 | 265.8 | 5093.4 |
| random | 30% | 12,003 | 398.7 | 7640.1 |
| random | 50% | 20,004 | 664.5 | 12732.9 |
| response | 5% | 2,001 | 75.5 | 1974.8 |
| response | 10% | 4,001 | 198.9 | 3913.5 |
| response | 20% | 8,002 | 249.6 | 7494.9 |
| response | 30% | 12,003 | 240.1 | 10728.1 |
| response | 50% | 20,004 | 650.4 | 16498.3 |
| uplift s_learner | 5% | 2,001 | 334.8 | 1180.5 |
| uplift s_learner | 10% | 4,001 | 445.5 | 2222.9 |
| uplift s_learner | 20% | 8,002 | 649.1 | 4369.7 |
| uplift s_learner | 30% | 12,003 | 586.7 | 6482.5 |
| uplift s_learner | 50% | 20,004 | 908.1 | 11052.2 |
| uplift t_learner | 5% | 2,001 | 332.8 | 1192.5 |
| uplift t_learner | 10% | 4,001 | 383.6 | 2240.9 |
| uplift t_learner | 20% | 8,002 | 507.2 | 4447.7 |
| uplift t_learner | 30% | 12,003 | 534.8 | 6586.5 |
| uplift t_learner | 50% | 20,004 | 974.2 | 11264.3 |
