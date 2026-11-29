# Tổng quan dự án

**Hệ thống hỗ trợ tối ưu phân bổ ưu đãi khách hàng dựa trên Uplift Modeling – Nhóm 14**

## 1. Bài toán và hướng tiếp cận

Trong các chiến dịch tiếp thị, doanh nghiệp thường phải lựa chọn một nhóm khách hàng để gửi ưu đãi do nguồn lực có hạn. Nếu chỉ dựa trên xác suất mua hàng, ưu đãi có thể được phân bổ cho những khách hàng vốn đã có nhu cầu mua, làm phát sinh chi phí nhưng không tạo ra nhiều khách mua tăng thêm.

Đề tài sử dụng Uplift Modeling để ước lượng mức thay đổi xác suất mua hàng khi khách hàng được chỉ định tiếp cận ưu đãi so với khi không được chỉ định. Hệ thống triển khai bốn chính sách phân bổ:

| Chính sách        | Cơ sở lựa chọn                                                    |
| ----------------- | ----------------------------------------------------------------- |
| Random            | Lựa chọn ngẫu nhiên, dùng làm đối chứng.                          |
| Response Modeling | Xếp hạng theo xác suất mua khi được can thiệp.                    |
| Uplift S-Learner  | Ước lượng uplift bằng một mô hình chung có biến can thiệp.        |
| Uplift T-Learner  | Ước lượng uplift bằng hai mô hình riêng cho Treatment và Control. |

Hệ thống giải quyết hai bài toán:

- **Phân bổ theo hạn mức cho trước:** lựa chọn tối đa K khách hàng đủ điều kiện nhằm tối đa hóa tổng uplift dự đoán.
- **Xác định hạn mức tham chiếu:** phân tích hiệu quả kinh tế theo lợi nhuận, giới hạn ngân sách hoặc mục tiêu tăng khách mua.

Ứng dụng hỗ trợ chấm điểm, phân bổ, so sánh phương pháp, phê duyệt và xuất danh sách khách hàng. Hệ thống không trực tiếp thực hiện việc gửi ưu đãi.

## 2. Dữ liệu nghiên cứu

Đề tài sử dụng bộ dữ liệu [X5 RetailHero Uplift Modeling](https://ods.ai/competitions/x5-retailhero-uplift-modeling/data), được thu thập từ thí nghiệm ngẫu nhiên trong lĩnh vực bán lẻ năm 2019.

- 200.039 khách hàng có nhãn, khoảng 45,8 triệu dòng lịch sử mua hàng.
- `treatment_flg`: chỉ định khách hàng vào nhóm liên lạc gửi ưu đãi (1) hoặc nhóm đối chứng (0).
- `target`: khách hàng có mua hàng hay không.

Dữ liệu hồ sơ và lịch sử giao dịch được tổng hợp theo khách hàng để xây dựng 19 đặc trưng, bao gồm thông tin nhân khẩu học, thẻ thành viên, tần suất mua, chi tiêu, thời gian từ lần mua gần nhất, cửa hàng và điểm thưởng.

Quá trình xử lý chỉ sử dụng thông tin trước mốc tham chiếu 19/03/2019. Các lần đổi điểm sau mốc này được xử lý như chưa xảy ra; tuổi ngoài khoảng 14–100 được coi là thiếu. Bộ tiền xử lý của mô hình được fit trên tập train.

Mã xử lý dữ liệu: [`model_service/scripts/build_x5.py`](model_service/scripts/build_x5.py).

## 3. Kiến trúc hệ thống

```text
Frontend (:5173) ──> Backend (:8082) ──> Model Service (:8001)
                          │
                          ▼
                     PostgreSQL 16
```

| Thành phần       | Công nghệ                                     | Vai trò                                                                  |
| ---------------- | --------------------------------------------- | ------------------------------------------------------------------------ |
| `frontend/`      | React, TypeScript, Vite, Ant Design, Recharts | Giao diện, phân tích và trực quan hóa kết quả.                           |
| `backend/`       | FastAPI, SQLAlchemy, Alembic                  | Kiểm tra dữ liệu, điều phối chấm điểm, phân bổ Top-K và quản lý kết quả. |
| `model_service/` | FastAPI, scikit-learn                         | Xử lý dữ liệu, huấn luyện, đánh giá và cung cấp API chấm điểm.           |
| PostgreSQL       | PostgreSQL 16                                 | Lưu tập khách hàng, kịch bản và kết quả phân bổ.                         |

Các thành phần giao tiếp qua REST API. Hợp đồng API của Model Service được định nghĩa tại `model_service/contracts/openapi-model.yaml`. Thông tin phiên bản và danh sách đặc trưng được cung cấp qua `GET /v1/info`.

Hệ thống được triển khai bằng Docker Compose. Backend sử dụng cổng 8080 trong container và cổng 8082 trên máy. Hướng dẫn cài đặt và khởi chạy được trình bày trong [README.md](README.md).

## 4. Quy trình xây dựng và đánh giá mô hình

Pipeline nghiên cứu nằm trong `model_service/`, gồm các bước sau:

| Bước                | Script                          | Nội dung                                              |
| ------------------- | ------------------------------- | ----------------------------------------------------- |
| Chuẩn bị dữ liệu    | `download_x5.py`, `build_x5.py` | Tải dữ liệu và xây dựng đặc trưng.                    |
| Kiểm tra dữ liệu    | `audit.py`                      | Kiểm tra chất lượng và phân bố dữ liệu.               |
| Chia dữ liệu        | `prepare.py`                    | Phân tầng theo Treatment và Target.                   |
| Huấn luyện          | `train.py`                      | Huấn luyện và lựa chọn cấu hình trên validation.      |
| Kiểm tra độ ổn định | `stability.py`                  | Đánh giá qua 5 lần chia lại train/validation.         |
| Khóa nghiên cứu     | `freeze.py`                     | Lưu thông tin mô hình và hash của protocol, cấu hình. |
| Đánh giá            | `evaluate_test.py`              | Đánh giá chính thức trên test.                        |
| Phân tích kinh tế   | `budget_analysis.py`            | Xây dựng đường hiệu quả kinh tế và phân tích bổ sung. |
| Chuẩn bị demo       | `export_demo.py`                | Xuất 2.000 khách hàng từ tập test.                    |

Dữ liệu được chia thành train (128.025 khách), validation (32.006 khách) và test (40.008 khách). Tập test không được sử dụng để huấn luyện hoặc lựa chọn cấu hình mô hình.

### 4.1. Phương pháp chấm điểm

Với đặc trưng khách hàng X, điểm uplift được tính bằng hiệu hai xác suất mua dự đoán:

`uplift(X) = p1(X) - p0(X)`

Trong đó `p1` và `p0` lần lượt là xác suất mua dự đoán khi được chỉ định can thiệp và khi không được chỉ định. Điểm này biểu diễn tác động tăng thêm kỳ vọng theo đặc trưng, không phải kết quả phản thực quan sát được của từng khách hàng.

Response được huấn luyện trên nhóm Treatment. S-Learner sử dụng một mô hình chung với biến Treatment, còn T-Learner sử dụng hai mô hình riêng. Logistic Regression và HistGradientBoosting được sử dụng làm mô hình nền. Response được lựa chọn theo AUC trên nhóm Treatment của validation; các mô hình Uplift được lựa chọn theo Incremental@20%.

### 4.2. Phương pháp đánh giá

- Incremental@K: ước lượng số khách mua tăng thêm trong tập được lựa chọn bằng IPW, sử dụng propensity ước lượng từ train (xấp xỉ 0,5).
- Qini và AUUC: đánh giá chất lượng xếp hạng theo tác động.
- Uplift Calibration: so sánh uplift dự đoán với tác động quan sát ở cấp nhóm.
- Bootstrap ghép cặp (1.000 lần): ước lượng khoảng tin cậy 95% cho hiệu quả và chênh lệch giữa các chính sách.

Hạn mức nghiên cứu chính là 20%; các mức đánh giá bổ sung là 10%, 30% và 50%. Random trên ứng dụng dùng điểm băm xác định từ seed và ID khách hàng; đối chứng Random trong bảng kết quả chính sử dụng kỳ vọng phân bổ ngẫu nhiên.

Protocol và cấu hình nghiên cứu được khóa trước khi đánh giá test. Không chỉnh sửa các tệp đã khóa hoặc chạy lại `evaluate_test.py` để cập nhật kết quả cũ.

## 5. Phân bổ ưu đãi và phân tích hạn mức

### 5.1. Phân bổ Top-K

Backend tiếp nhận tập khách hàng, kịch bản và phương pháp phân bổ, sau đó gọi Model Service để chấm điểm khách hàng theo lô tối đa 1.000 khách.

Khách hàng được lọc theo điều kiện `eligible` và sắp xếp theo điểm giảm dần; trường hợp bằng điểm được xử lý theo `customer_id` tăng dần. Nếu hạn mức nhập theo tỷ lệ, K được tính bằng cách làm tròn lên trên số khách đủ điều kiện (tối thiểu 1). Với chính sách Uplift, chỉ khách có uplift dương được lựa chọn nên số khách thực tế có thể nhỏ hơn K.

Kết quả được lưu cùng điểm, trạng thái và lý do lựa chọn để phục vụ so sánh, phê duyệt và xuất CSV. Logic phân bổ nằm tại `backend/app/api.py`.

### 5.2. Phân tích hiệu quả kinh tế

Do X5 không cung cấp dữ liệu chi phí ưu đãi thực tế, hệ thống sử dụng các tham số kinh tế do người dùng nhập. Lợi nhuận tăng thêm ròng ước tính tại hạn mức K được tính theo:

```text
Lợi nhuận(K) = m × I(K) - c × N(K) - d × P(K)
```

Trong đó:

- `I(K)`: số khách mua tăng thêm ước tính.
- `N(K)`: số khách được lựa chọn.
- `P(K)`: số khách mua ước tính nếu tập được chọn được chỉ định can thiệp.
- `m`, `c`, `d`: lợi nhuận đóng góp trên mỗi khách mua, chi phí liên lạc và chi phí giảm giá bình quân giả định trên mỗi khách mua được chỉ định can thiệp.

Hệ thống hỗ trợ ba mục tiêu: lựa chọn hạn mức theo lợi nhuận bằng quy tắc One-SE, tối đa số suất trong giới hạn ngân sách hoặc chọn hạn mức nhỏ nhất đáp ứng mục tiêu tăng khách mua. Hạn mức được lựa chọn trên validation và đánh giá lại trên test.

Phân tích được thực hiện trên đường hiệu quả của từng chính sách xếp hạng đã xây dựng từ X5. Tỷ lệ đề xuất là giá trị tham chiếu khi chuyển sang phân bổ cho tập khách hàng mới, không phải kết quả tối ưu lợi nhuận trực tiếp trên tập khách mới.

## 6. Kết quả thực nghiệm

Phiên bản mô hình: `x5-s-hgb-20261129`. Mô hình Uplift mặc định là S-Learner sử dụng HistGradientBoosting, được lựa chọn trên validation.

Trên tập test, max |SMD| là 0,0212, ATE đạt 3,3239 điểm phần trăm (CI 95% [2,3732; 4,2747]) và AUC của Response trên nhóm Treatment đạt 0,7715.

Kết quả tại hạn mức 20% (8.002 khách):

| Chính sách | Incremental@20% | CI 95%           |   AUUC |
| ---------- | --------------: | ---------------- | -----: |
| Random     |          265,81 | [140,19; 381,79] | 664,51 |
| Response   |          249,64 | [-86,46; 579,82] | 640,59 |
| S-Learner  |          649,10 | [375,01; 865,16] | 857,07 |
| T-Learner  |          507,21 | [253,11; 771,19] | 878,64 |

S-Learner có số khách mua tăng thêm ước tính cao nhất tại hạn mức chính, cải thiện 383,29 khách so với Random (CI 95% [131,17; 582,91]). Hai mô hình Uplift có AUUC cao hơn các đối chứng về điểm ước lượng. Chênh lệch S-Learner so với Response là 399,45 khách (CI 95% [-50,58; 771,64]); chưa đủ bằng chứng xác lập ưu thế thống kê theo kiểm định chính thức. Kết quả chi tiết và kết luận nghiên cứu được lưu trong `research/results.md`.

Phân tích đặc điểm khách hàng tại hạn mức 20% cho thấy Response có xu hướng lựa chọn khách hàng mua thường xuyên và có tỷ lệ mua nền cao, trong khi nhóm được S-Learner lựa chọn có chênh lệch tỷ lệ mua giữa Treatment và Control lớn hơn. Đây là phân tích mô tả cấp nhóm, không phải kết luận về tác động nhân quả của từng đặc trưng.

Phân tích kinh tế là nội dung mở rộng hậu nghiệm trên các mô hình đã khóa. Các giá trị tiền tệ là ước tính theo giả định, không phải doanh thu hoặc lợi nhuận thực tế. Kết quả nghiên cứu chỉ phản ánh bối cảnh thí nghiệm X5; cần đánh giá lại khi áp dụng cho chiến dịch khác.

## 7. Các chức năng của ứng dụng

| Trang               | Chức năng                                                              |
| ------------------- | ---------------------------------------------------------------------- |
| Tổng quan           | Giới thiệu quy trình và kết quả nghiên cứu chính.                      |
| Tập khách hàng      | Nhập CSV, kiểm tra và xem thông tin tập khách hàng.                    |
| Kịch bản ưu đãi     | Thiết lập kịch bản và hạn mức phân bổ.                                 |
| Phân bổ ưu đãi      | Chấm điểm, lựa chọn khách hàng theo chính sách.                        |
| Chi tiết phân bổ    | Xem điểm, lý do lựa chọn, mô phỏng hạn mức, phê duyệt và xuất CSV.     |
| So sánh phương pháp | So sánh tập khách hàng được lựa chọn và kết quả dự đoán.               |
| Lịch sử phân bổ     | Tra cứu các lần phân bổ đã lưu.                                        |
| Đánh giá mô hình    | Xem kết quả thực nghiệm, chỉ số đánh giá và phân tích nhóm khách hàng. |
| Tối ưu ngân sách    | Phân tích hiệu quả kinh tế và xác định hạn mức tham chiếu.             |

Điểm hiển thị trên tập khách hàng demo là kết quả dự đoán. Đánh giá hiệu quả phương pháp dựa trên kết quả thực nghiệm đã lưu, không dựa trên điểm dự đoán của tập demo.

## 8. Tài liệu và mã nguồn liên quan

| Đường dẫn                                   | Nội dung                                                  |
| ------------------------------------------- | --------------------------------------------------------- |
| [`README.md`](README.md)                    | Hướng dẫn cài đặt, sử dụng và kiểm thử hệ thống.          |
| `model_service/research/protocol.md`        | Thiết kế nghiên cứu đã khóa.                              |
| `model_service/research/data_audit.md`      | Kết quả kiểm tra dữ liệu.                                 |
| `model_service/research/results.md`         | Kết quả thực nghiệm chính thức.                           |
| `model_service/research/budget_analysis.md` | Phân tích kinh tế và phân tích bổ sung.                   |
| `model_service/artifacts/`                  | Mô hình, metadata, báo cáo đánh giá và dữ liệu demo.      |
| `model_service/uplift/`                     | Các phương pháp chấm điểm, đánh giá và phân tích kinh tế. |
| `backend/app/`                              | API nghiệp vụ và logic phân bổ.                           |
| `frontend/src/pages/`                       | Các trang chức năng của ứng dụng.                         |
| `frontend/src/lib/budget.ts`                | Logic lựa chọn hạn mức theo mục tiêu kinh tế.             |
