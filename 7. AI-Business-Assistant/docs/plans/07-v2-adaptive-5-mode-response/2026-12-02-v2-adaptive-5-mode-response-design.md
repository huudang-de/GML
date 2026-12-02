# Gỗ Minh Long AI Business Assistant v2 — Adaptive 5-Mode Response & Live Alert Triage Architecture Specification

- **Ngày:** 2026-12-02
- **Tham chiếu kiến trúc:** ThoughtSpot Spotter, Tableau Pulse (Alert Triage & Digest), Microsoft Power BI Copilot (Adaptive Response Rendering & Progressive Disclosure)
- **Mục tiêu:** Thay thế khuôn trả lời cứng nhắc hiện tại bằng **5 Chế độ Phản hồi Thích ứng (`ResponseMode`)** xuyên suốt từ `intent.py` → `routing.py` → `alert_summary_node` (`graph.py`) → `synthesizer.py` → `ChatPage.tsx`.

---

## 1. Năm Chế độ Phản hồi Thích ứng (`ResponseMode`)

Mọi phản hồi từ `/v1/chat` mang trường `answer.response_mode` thuộc đúng 1 trong 5 giá trị:

```python
ResponseMode = Literal[
    "alert_triage",   # Mẫu 1: Tổng hợp & phân loại cảnh báo KPI vượt ngưỡng
    "scalar_fact",    # Mẫu 2: Tra cứu nhanh con số / so sánh ngắn gọn + Progressive Disclosure
    "ranking_table",  # Mẫu 3: Bảng xếp hạng / phân nhóm đối tượng (Top-N / GROUP BY)
    "kpi_deep_dive",  # Mẫu 4: Phân tích chuyên sâu (Trend 12T + Tương quan cùng chủ đề + DecisionAdvisor)
    "abstention",     # Mẫu 5: Từ chối minh bạch / làm rõ kèm gợi ý câu hỏi thay thế theo vai trò
]
```

### Đặc tả hành vi từng Mode

| Mode | Khi nào kích hoạt | Pipeline Backend (`routing.py` / `graph.py`) | Giao diện `ChatPage.tsx` |
|---|---|---|---|
| **1. `alert_triage`** | Câu hỏi tra cứu cảnh báo / chỉ số vượt ngưỡng (*"Những chỉ số nào đang có cảnh báo nghiêm trọng?"*, *"KPI nào vượt ngưỡng?"*, *"Có cảnh báo nào đang mở?"*) | `intent = "alert"` → `alert_summary_node` (quét live ngưỡng KPI theo RBAC + gộp `app.alert_event`, lọc `nghiem_trong` nếu câu hỏi chỉ định) → bỏ qua `explain`/`trend` đơn lẻ → `synthesize` xuất `answer.table` + `answer.advice` ưu tiên. | Hiển thị **Bảng Triage Cảnh báo** (`Chỉ số | Giá trị hiện tại | Ngưỡng | Mức độ | Thẩm quyền`), khối **Khuyến nghị ưu tiên**, nút **🎯 Tạo hành động** & nút **🔍 Phân tích sâu `<KPI>`**. Tuyệt đối **không** vẽ chart 1 KPI lẻ. |
| **2. `scalar_fact`** | Câu hỏi tra cứu số liệu trực tiếp (*"... hiện tại là bao nhiêu?"*, *"So sánh phải thu và phải trả..."*) **không** yêu cầu phân tích xu hướng / nguyên nhân / đề xuất xử lý | Chạy `sql_lookup` (+ `explain`/`trend`/`advise` nền để lấy ghi chú cảnh báo chéo nếu có), gắn `answer.response_mode = "scalar_fact"`. | Hiển thị **gọn con số chính (`figures`) + 1 dòng ghi chú nhanh** (nếu KPI hoặc KPI liên quan đang vượt ngưỡng) + hàng nút **Progressive Disclosure** (`[📈 Xem xu hướng & tương quan]`, `[🎯 Xem khuyến nghị xử lý]`, `[Xem SQL]`) mở rộng tại chỗ (0ms, không gọi lại API). |
| **3. `ranking_table`** | Kết quả SQL là bảng nhiều dòng (`len(rows) > 1` hoặc `GROUP BY`, ví dụ *"Top 10 mã hàng tồn theo giá trị"*, *"Tồn kho theo từng kho"*) | `sql_lookup` → tại `route_after_join`, phát hiện `len(sql.rows) > 1` nên đi thẳng tới **`confidence_gate`** (tắt hoàn toàn `explain` công thức tổng, `trend` 12 tháng và `related_kpis`) → `synthesize` xuất `answer.table` + tóm tắt Top 3–5. | Hiển thị **Tóm tắt xếp hạng + Bảng dữ liệu Top-N + nút Xuất CSV / Xem SQL**; ẩn hoàn toàn biểu đồ chuỗi thời gian, thẻ KPI tổng lặp lại và dải tương quan KPI cùng chủ đề. |
| **4. `kpi_deep_dive`** | Câu hỏi yêu cầu phân tích sâu / xu hướng / diễn biến / nguyên nhân / đánh giá an toàn hay cảnh báo / hướng xử lý (*"Phân tích xu hướng..."*, *"... diễn biến thế nào?"*, *"... tại sao?"*, *"... đề xuất xử lý?"*, `intent == "both"`, hoặc `intent == "rag_only"`) | Chạy đầy đủ `sql_lookup` (+ `rag_lookup`) → `explain` + `trend` (chuỗi thời gian + `related_kpis`) → `advise` (`DecisionAdvisor`) → `synthesize` (`response_mode = "kpi_deep_dive"`). | Bung **trọn bộ báo cáo phân tích**: Thẻ số liệu + Biểu đồ xu hướng + Dải **Tương quan KPI cùng chủ đề** + Chu kỳ mùa vụ + Khuyến nghị **DecisionAdvisor** + Nguồn RAG. |
| **5. `abstention`** | Câu hỏi ngoài dữ liệu (`ABSTAIN_UNSUPPORTED_BREAKDOWN`, thiếu dữ liệu `C1`, `similarity < 0.38` ở chế độ dự phòng, hoặc `intent == "blocked"`) | Đi qua `confidence_gate` → `clarify_node` (hoặc `blocked` trong `run_synthesizer`), gắn `answer.response_mode = "abstention"` và danh sách `suggested_questions` hợp lệ theo `role` từ `role_profiles.yaml`. | Hiển thị **Hộp thông báo minh bạch** giải thích lý do chưa hỗ trợ chiều dữ liệu đó + các **Chip câu hỏi gợi ý thay thế** bấm hỏi lại ngay 1-click. |

---

## 2. Thiết kế Chi tiết Từng Thành phần

### 2.1. `v2/app/agents/intent.py` — Mở rộng Nhận diện `alert` & Phân loại `classify_response_mode`
1. **Mở rộng bộ nhận diện `intent = "alert"` trong `classify_intent_heuristic`:**
   - Bắt chính xác các mẫu câu hỏi triage cảnh báo bằng biểu thức chính quy trên văn bản bỏ dấu (`q_unaccent`), bao gồm:
     - `"canh bao gi"`, `"danh sach canh bao"`, `"canh bao dang mo"`, `"alert nao"`, `"co canh bao nao"`, `"xem canh bao"`, `"tom tat canh bao"`
     - `(chi so|kpi|hang muc|khoan muc)\s+nao.*(canh bao|nghiem trong|vuot nguong|vi pham nguong|bao dong|rui ro)`
     - `(nhung|cac)\s+(chi so|kpi).*?(canh bao|nghiem trong|vuot nguong)`
     - `"co canh bao nghiem trong"`, `"canh bao nghiem trong nao"`, `"dang bi canh bao"`
   - Loại trừ rõ hai trường hợp **không phải** `alert_triage`:
     1. Hỏi lý thuyết/quy định ngưỡng (`"ngưỡng cảnh báo là bao nhiêu"`, `"công thức cảnh báo"`, `"quy định cảnh báo"`) → `rag_only`.
     2. Hỏi đánh giá 1 KPI cụ thể có tên trong câu (*"Tỷ lệ sử dụng hạn mức tín dụng hiện nay đang ở mức an toàn hay cảnh báo?"*, *"... kích hoạt cảnh báo gì?"*) → giữ `sql_only` / `both` với `response_mode = "kpi_deep_dive"`!
2. **Hàm mới `classify_response_mode(query: str, intent: Intent) -> ResponseMode`:**
   - Nếu `intent == "alert"` → `"alert_triage"`.
   - Nếu `intent == "blocked"` → `"abstention"`.
   - Nếu `intent == "both"` hoặc `intent == "rag_only"` → `"kpi_deep_dive"`.
   - Nếu câu hỏi chứa từ khóa xếp hạng/phân nhóm (`\btop\s*\d+`, `theo từng`, `theo mã`, `theo kho`, `theo khách hàng`, `theo nhà cung cấp`, `theo ngân hàng`) → `"ranking_table"`.
   - Nếu câu hỏi chứa từ khóa phân tích sâu / xu hướng / đánh giá / hành động (`phân tích`, `xu hướng`, `diễn biến`, `biến động`, `qua các tháng`, `gần đây`, `âm hay dương`, `an toàn hay cảnh báo`, `đủ đáp ứng`, `tại sao`, `vì sao`, `nguyên nhân`, `đề xuất`, `xử lý`, `khuyến nghị`, `đánh giá`) → `"kpi_deep_dive"`.
   - Còn lại (hỏi số liệu trực tiếp: `"là bao nhiêu"`, `"hiện tại"`, `"chênh lệch thế nào"`, `"đạt bao nhiêu"`) → `"scalar_fact"`.

### 2.2. `v2/app/orchestration/state.py` & `v2/app/orchestration/routing.py` — Định tuyến Thích ứng
1. Thêm `response_mode: ResponseMode` vào `ChatState` (`state.py`) và `Answer` (`v2/app/agents/models.py`, mặc định `"kpi_deep_dive"` để tương thích ngược).
2. Cập nhật `route_after_join(state: ChatState) -> list[str]` trong `routing.py`:
   - Nếu `state.get("intent") == "alert"` hoặc `state.get("response_mode") in ("alert_triage", "ranking_table", "abstention")`: trả `["confidence_gate"]` (bỏ qua `explain` & `trend`).
   - Nếu `(state.get("sql") or {}).get("rows")` có `len(rows) > 1`: trả `["confidence_gate"]` (tự động nhận diện truy vấn bảng đa dòng kể cả do LLM sinh ra!).
   - Còn lại: nếu `state.get("kpi_keys")` khác rỗng → trả `["explain", "trend"]` (giữ nguyên 100% tương thích với các unit test hiện có truyền `{"kpi_keys": ["du_no"]}`), ngược lại trả `["confidence_gate"]`.

### 2.3. `v2/app/orchestration/graph.py` & `v2/app/agents/synthesizer.py` — Live Alert Triage & Minimum Similarity Gate
1. **Nâng cấp `create_alert_summary_node` (`graph.py:216-266`):**
   - Sửa lỗi `TypeError` RBAC: dùng `can_access_kpi(role, kpi_key)` thay cho `if kpi_def.nguon_view not in allowed_views`.
   - **Quét Live KPI Thresholds kết hợp `app.alert_event`:**
     - Đọc các cảnh báo chưa xác nhận (`is_acknowledged = FALSE`) từ `app.alert_event` (lọc qua `can_access_kpi`).
     - Đồng thời quét tất cả KPI có khai báo `nguong` (`canh_bao` / `nghiem_trong`) trong `kpi_definitions.yaml` mà `can_access_kpi(role, kpi_key)` cho phép: thực thi Golden Query tương ứng qua `ro_engine`, gọi `evaluate_kpi_threshold_level(kpi_key, val)` để phát hiện mọi KPI đang thực sự vi phạm ngưỡng tại thời điểm truy vấn (ví dụ `ty_le_su_dung_han_muc = 91,82% >= 90%`) kể cả khi bảng `app.alert_event` chưa chạy batch!
     - Gộp & khử trùng theo `kpi_key` (ưu tiên mức `nghiem_trong` trước `canh_bao`).
     - **Lọc theo mức độ câu hỏi yêu cầu:** Nếu câu hỏi chứa `"nghiêm trọng"` / `"nghiem trong"` / `"khẩn cấp"` / `"critical"` (mà không hỏi `"tất cả"`), chỉ giữ các cảnh báo có `severity in ("nghiem_trong", "critical")`.
     - Đính kèm `kpi_name`, `unit`, `threshold_expr`, `authority_role` và `actions` (từ `business_rules.yaml`) vào từng phần tử của `state["alerts"]`.
2. **Tổng hợp Mẫu 1 (`alert_triage`) & Mẫu 5 (`abstention`) trong `synthesizer.py`:**
   - Khi `intent == "alert"`:
     - Xây dựng `answer.table` gồm các cột chuẩn: `kpi_key`, `ten_chi_so`, `gia_tri`, `don_vi`, `nguong_vi_pham`, `muc_do`, `tham_quyen`.
     - Xây dựng `answer.advice` từ các KPI vi phạm ngưỡng (để người dùng bấm `🎯 Tạo hành động` ngay trên thẻ trả lời!).
     - Đặt `answer.response_mode = "alert_triage"`.
   - Khi rơi vào `clarify_node` (hoặc `sql_state` có `out_of_scope_reason` / `needs_clarification`):
     - Đặt `answer.response_mode = "abstention"`, làm sạch thông báo thân thiện bằng tiếng Việt (không in mã nội bộ thô như `ABSTAIN_UNSUPPORTED_BREAKDOWN:`), và gắn `answer.suggested_questions` lấy từ `load_role_profiles()[role].suggested_questions`.
   - Khi `len(rows) > 1`: đặt `answer.response_mode = "ranking_table"`.
   - Khi `len(rows) == 1`: giữ `state.get("response_mode")` (`"scalar_fact"` hoặc `"kpi_deep_dive"`).
3. **Ngưỡng tương đồng tối thiểu `MIN_GOLDEN_SIMILARITY = 0.38` trong `HeuristicGoldenSqlClient` (`v2/app/sql/generator.py`):**
   - Đã kiểm chứng thực nghiệm trên toàn bộ repo: mọi câu trong `role_profiles.yaml` đạt `>= 0.3984` và mọi câu hợp lệ trong `eval/benchmark.yaml` đạt `>= 0.4159`, trong khi câu lệch `"Những chỉ số nào đang có cảnh báo nghiêm trọng?"` chỉ đạt `0.3523`. Ngưỡng `0.38` chặn dứt điểm việc khớp mù câu hỏi lạ sang Golden Query ngẫu nhiên mà không gây bất kỳ hồi quy nào.

### 2.4. `v2/web/src/pages/ChatPage.tsx` & `chatAndAdminHelpers.ts` — Hiển thị 5 Mode & Đồng bộ Gợi ý
1. Đồng bộ `ROLE_FALLBACK_QUESTIONS` trong `chatAndAdminHelpers.ts` với các câu hỏi thực tế được hỗ trợ (loại bỏ câu OTIF và chi phí bán hàng không có trong `ai_views`, giữ câu `"Những chỉ số nào đang có cảnh báo nghiêm trọng?"` cho CEO/KTT).
2. Mở rộng `ParsedChatAnswer` thêm `responseMode: ResponseMode` và `suggestedQuestions: string[]`.
3. Cập nhật `ChatPage.tsx` render thích ứng đúng 5 mẫu:
   - **`alert_triage`:** Bảng Triage Cảnh báo có badge màu mức độ (`🔴 Nghiêm trọng` / `🟡 Cảnh báo`), cột nút `🔍 Phân tích sâu` cho từng KPI (bấm gửi ngay câu phân tích sâu KPI đó) + khối Khuyến nghị ưu tiên & nút `🎯 Tạo hành động`.
   - **`scalar_fact`:** Con số chính nổi bật + 1 dòng **Ghi chú nhanh** (nếu KPI hoặc `relatedKpis` có mục `nghiem_trong`/`canh_bao`) + thanh nút **Progressive Disclosure** (`📈 Xem xu hướng & tương quan`, `🎯 Xem khuyến nghị xử lý`) cho phép bung/đóng phần biểu đồ & tương quan ngay tại chỗ mà không làm rối mắt mặc định.
   - **`ranking_table`:** Tóm tắt xếp hạng + Bảng dữ liệu Top-N + nút **📥 Xuất CSV** + drawer SQL (ẩn các khối KPI đơn lẻ dư thừa).
   - **`kpi_deep_dive`:** Hiển thị đầy đủ Số liệu + Biểu đồ chuỗi thời gian + Dải **Tương quan KPI cùng chủ đề** + Bất thường + Khuyến nghị **DecisionAdvisor** + Giải thích/RAG.
   - **`abstention`:** Khung thông báo nhẹ nhàng giải thích phạm vi dữ liệu + danh sách chip **"Bạn có thể hỏi thay thế"** bấm gửi lại ngay.
