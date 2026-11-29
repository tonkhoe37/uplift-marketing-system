# Frontend: Hệ thống hỗ trợ phân bổ ưu đãi dựa trên Uplift Modeling (Nhóm 14)

Phần của **Người 3** theo `TONG_HOP_DE_TAI.md` (Phần D). React + Vite + TypeScript, Ant Design, Recharts, PapaParse.

Frontend **chỉ gọi Backend** qua `VITE_API_BASE_URL` (14 API trong `openapi-backend.yaml`), không gọi Model, không tự tính điểm, không sắp xếp lại kết quả.

---

## 1. Chạy nhanh

Cần Node.js 20 trở lên (đã thử với Node 22).

```bash
npm install
```

### a) Chạy với Backend giả (chưa cần Backend thật)

```bash
npm run dev:mock
```

Mở http://localhost:5173. Mọi request tới `/api/v1/*` được **MSW** trả lời ngay trong trình duyệt, theo đúng quy tắc mục C2 (kiểm tra dữ liệu, `k_effective`, sắp xếp theo code point, `reason`, xuất CSV...). Dữ liệu đều có `mock: true` nên trang luôn hiện banner **MOCK — KHÔNG PHẢI KẾT QUẢ THẬT**.

- Đã nạp sẵn: 1 tập 200 khách (`examples/sample_candidates_MOCK.csv`) và 1 kịch bản K = 20%.
- Nút **Mock** ở góc dưới phải mở bảng điều khiển: bật/tắt `model_ready`, đổi trạng thái trang Đánh giá (completed / pending / failed), giả lập lỗi 503/502 khi phân bổ.
- Dữ liệu giả mất khi tải lại trang (F5).
- Thư mục `sample-data/`:
  - Khi demo với model thật: dùng `model_service/artifacts/demo_candidates.csv` (2.000 khách lấy từ tập test X5, sinh ra khi chạy pipeline của Người 1).
  - `demo_candidates_MOCK_2000.csv`: khách giả, chỉ để tập với `npm run dev:mock` (có ô trống để thử feature null).
  - `csv_co_loi_MOCK.csv`: thử thông báo lỗi.

### b) Chạy với Backend thật

```bash
cp .env.example .env      # sửa VITE_API_BASE_URL nếu Backend không ở http://localhost:8080
npm run dev
```

Backend cần bật CORS cho `http://localhost:5173` (mục A7).

### c) Build và Docker

```bash
npm run build             # kiểm tra kiểu + build ra thư mục dist/
npm run preview           # xem bản build ở cổng 5173

docker build --build-arg VITE_API_BASE_URL=http://localhost:8080 -t nhom14-frontend .
docker run -p 5173:5173 nhom14-frontend
```

Đoạn cho `docker-compose.yml` (Người 2 ghép vào file chung):

```yaml
  frontend:
    build:
      context: ./frontend
      args:
        VITE_API_BASE_URL: http://localhost:8080   # địa chỉ TRÌNH DUYỆT gọi Backend
    ports:
      - "5173:5173"
    depends_on:
      - backend
```

> `VITE_API_BASE_URL` là địa chỉ mà **trình duyệt của người dùng** gọi tới, nên giữ `http://localhost:8080`, không dùng `http://backend:8080` (tên service chỉ dùng được giữa các container). Biến này gắn vào code lúc build nên phải truyền bằng `build.args`, đổi giá trị thì phải build lại.

### d) Kiểm thử

```bash
npm test                  # 27 test: đọc CSV (D2/D3), logic Backend giả (C3), thông báo lỗi, JSON mẫu
npm run typecheck
```

---

## 2. Các màn hình (mục D1)

| Màn hình | Đường dẫn | API dùng |
|---|---|---|
| Tổng quan: phiên bản model, treatment, tình trạng hệ thống, quy trình demo | `/` | `GET /config`, `GET /health` |
| 1. Tập khách hàng: nhập CSV, kiểm tra lỗi, danh sách tập | `/batches` | `POST/GET /candidate-batches`, `GET /candidate-batches/{id}` |
| 2. Kịch bản ưu đãi: tên, mô tả, treatment, hạn mức `k` hoặc `k_pct` | `/campaigns` | `POST/GET /campaigns` |
| 3. Chạy phân bổ: chọn kịch bản, tập khách, phương pháp, variant, seed, đặt lại K | `/allocate` | `POST /allocations`, `GET /allocations?batch_id=` |
| 4. So sánh Response và Uplift: số khách trùng, biểu đồ phân tán p_control/p_treated | `/compare` | `GET /allocations`, `GET /allocations/{id}` |
| 5. Lịch sử và phê duyệt: xem lại, phê duyệt, tải CSV | `/history`, `/allocations/:id` | `GET /allocations`, `POST /allocations/{id}/approve`, `GET /allocations/{id}/export` |
| Đánh giá mô hình: Q1–Q7, bảng Δ, Incremental@K, Qini + AUUC, calibration, dữ liệu, kết luận | `/evaluation` | `GET /evaluation` |

## 3. Đối chiếu quy tắc bắt buộc (mục D2) và tự kiểm tra (mục D3)

| Yêu cầu | Cách làm | Kiểm chứng |
|---|---|---|
| Header và form dựng theo `/config.features`, không viết cứng | `parseCandidatesCsv(text, config.features, ...)`, form/bảng đọc `useConfig()` | test "dựng header theo danh sách feature truyền vào" |
| `customer_id` giữ nguyên ("0123", khoảng trắng, hoa thường) | PapaParse `dynamicTyping: false`, không trim | test + chạy thử trên trình duyệt |
| Ô trống → `null`, không phải 0 | `parseFeatureValue('') = null` | test |
| `eligible` nhận true/false/1/0, thiếu cột thì là true | `parseEligible` (nhận cả TRUE/FALSE của Excel) | test |
| Thiếu cột, không phải số, trùng ID, dòng thiếu cột: báo dòng + cột trước khi gửi | bảng lỗi Dòng / Cột / Giá trị / Lỗi, nút gửi bị khóa | test + ảnh chụp |
| Tối đa `limits.max_customers_per_batch` dòng | kiểm tra trước khi gửi | test |
| Không sắp xếp lại, không tự tính điểm, chỉ làm tròn khi hiển thị | bảng giữ thứ tự Backend trả về; điểm hiển thị 4 chữ số, rê chuột xem giá trị đầy đủ | - |
| Xuất CSV qua API của Backend | `GET /allocations/{id}/export?scope=all\|selected` rồi lưu file | chạy thử trên trình duyệt |
| Xử lý lỗi theo `error.code` | `MODEL_NOT_READY`/`MODEL_TIMEOUT` → "Mô hình chưa sẵn sàng, vui lòng thử lại sau."; `INVALID_FEATURE_SCHEMA` khi phân bổ → "Tập khách hàng không khớp phiên bản mô hình, vui lòng nhập lại."; lỗi khác → `message` | test `errors.test.ts` |
| App không trắng trang khi lỗi | `ErrorBoundary` cho từng trang, mọi lỗi API hiện trong hộp báo lỗi | chạy thử khi tắt Backend |
| Banner MOCK, cảnh báo model chưa sẵn sàng | thanh sọc cam trên mọi trang khi `mock_model = true`; cảnh báo khi `model_ready = false` | bảng điều khiển mock |
| Trang Đánh giá đủ 3 trạng thái | pending / failed (hiện `error_message`) / completed; nhãn MOCK khi `mock = true` | bảng điều khiển mock |
| Đổi `VITE_API_BASE_URL` sang Backend thật vẫn chạy | URL chỉ đọc từ biến môi trường | - |

Một vài lựa chọn nhỏ (có thể đổi nếu nhóm muốn khác):
- Ô `eligible` để trống (khi file có cột này) bị báo lỗi, không tự coi là true.
- Tên cột trong header được bỏ khoảng trắng thừa và ký tự BOM của Excel; giá trị `customer_id` thì giữ nguyên.
- File dùng dấu chấm phẩy (Excel cài đặt tiếng Việt hay xuất ra) được nhận diện và báo cách sửa.
- Số hiển thị theo kiểu Việt Nam (1.234,5678). File CSV xuất ra vẫn do Backend tạo, dùng dấu chấm thập phân.

## 4. Ghi chú khi ghép với Người 1 và Người 2

- **Người 2 (Backend):** bật CORS cho `http://localhost:5173`. Nếu muốn tên file CSV tải về theo Backend đặt, thêm header `Access-Control-Expose-Headers: Content-Disposition`; không có thì Frontend tự đặt tên `allocation_<id>_<scope>.csv`. Logic Backend giả nằm ở `src/mocks/backend.ts` và đã tái tạo đúng `examples/allocation_response.json` và `examples/config.json`, có thể dùng để đối chiếu.
- **Người 1 (Model):** trang Đánh giá đọc đúng các trường của `EvaluationReport` (kể cả `stability`, `runtime`, `diagnostics`). Mã `y_unit = incremental_conversions` được hiển thị là "Số lượt mua tăng thêm".
- Chuyển sang dữ liệu thật: chụp lại ảnh màn hình cho báo cáo khi `mock_model = false` (tài liệu không cho dùng dữ liệu mock trong báo cáo).

## 5. Cấu trúc thư mục

```text
src/
  api/          types.ts (kiểu theo OpenAPI), client.ts (fetch + ApiError), endpoints.ts (14 API), errors.ts
  context/      ConfigContext.tsx (GET /config khi mở app)
  components/   AppLayout, GlobalBanners (MOCK/model), AllocationResult, BudgetInput, ExportButtons, charts/...
  pages/        OverviewPage, BatchesPage, CampaignsPage, AllocatePage, ComparePage, HistoryPage, AllocationDetailPage, EvaluationPage
  lib/          csv.ts (đọc + kiểm tra CSV), format.ts (hiển thị số/ngày), labels.ts (nhãn tiếng Việt), colors.ts
  mocks/        Backend giả: handlers.ts (MSW), backend.ts (logic C2), model.ts (điểm giả + công thức random B2), fixtures/ (JSON mẫu)
sample-data/    CSV giả để tập (chế độ mock) và thử lỗi
Dockerfile, nginx.conf
```
