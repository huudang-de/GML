# Gỗ Minh Long AI Business Assistant v2 — Semantic SQL, Multi-Row Table Synthesis & Abstention Architecture Design

- **Ngày:** 2026-11-25
- **Tham chiếu kiến trúc:** WrenAI (MDL Semantic Layer + Deterministic Compiler + Abstention Gate), Vanna.ai (Few-shot Golden Query RAG + Self-Correction)
- **Mục tiêu:** Khắc phục triệt để tình trạng hệ thống trả lời tốt 18 KPI cố định nhưng trả lời sai hoặc ép về số tổng khi người dùng hỏi **ngoài 18 KPI** (ví dụ: *"Top 10 mã hàng tồn theo giá trị"*, *"Top 5 khách hàng nợ phải thu cao nhất"*, *"Tồn kho theo từng kho"*, *"Dư nợ theo ngân hàng"*).

---

## 1. Phân tích 5 Nguyên nhân Gốc rễ trong Code Hiện tại (Root-Cause Audit)

Qua kiểm tra trực tiếp mã nguồn `v2/`, có **5 điểm nghẽn kiến trúc** khiến câu hỏi `"Top 10 mã hàng tồn theo giá trị"` trả về nhầm tổng tồn kho `341,69 tỷ VNĐ`:

### Nguyên nhân 1: `GeminiSqlLLMClient` thiếu chuỗi Model Fallback & không bơm Few-Shot Golden Queries vào Prompt (`v2/app/sql/generator.py:297-350`)
- Khi model `gemini-3.8-flash` trả lỗi tạm thời `503 UNAVAILABLE` hoặc `429`, `GeminiSqlLLMClient` rơi thẳng xuống `HeuristicGoldenSqlClient` mà không thử model dự phòng (`gemini-2.5-flash` / `gemini-2.0-flash`).
- Ngay cả khi Gemini hoạt động, `system_prompt` (`generator.py:323-335`) chỉ truyền `ctx.catalog_markdown` và `ctx.c1_caveats`, **hoàn toàn bỏ quên `ctx.golden_matches` (các cặp câu hỏi – SQL chuẩn) và `ctx.matched_kpis` (công thức KPI chuẩn)**.

### Nguyên nhân 2: `v2/db/catalog.yaml` thiếu các cột kỹ thuật quan trọng có trong `v2/db/views.sql.j2`
- Trong `views.sql.j2`, các view có cột lọc bản ghi mới nhất và phân loại số dư như:
  - `ai_v_cong_no`: `rn` (`rn = 1` là số dư mới nhất của từng đối tác), `ending_debit_balance`, `ending_credit_balance`, `ending_balance`.
  - `ai_v_no_vay`: `rn`, `account_no` (`34111%`), `credit_balance`, `debit_balance`, `posting_date`.
  - `ai_v_tien_gui`: `remaining_value`, `maturity_date`.
- Vì `catalog.yaml` không khai báo các cột này kèm quy tắc lọc bắt buộc (`mandatory_filters`), LLM không biết phải thêm `WHERE record_type = 'balance'` hay `WHERE rn = 1` khi tự viết SQL ngoài 18 KPI.

### Nguyên nhân 3: `HeuristicGoldenSqlClient` thiếu Semantic Breakdown Compiler & thiếu Abstention Gate (`v2/app/sql/generator.py:213-231`)
- Khi rơi về `HeuristicGoldenSqlClient`, đoạn code dòng 214–230 lấy luôn `ctx.golden_matches[0]` (`GQ_10_INV_VAL`: `SELECT SUM(total_value) FROM ai_views.ai_v_ton_kho WHERE record_type = 'balance'`) bất kể câu hỏi có từ khóa phân tích chiều dữ liệu (`Top 10`, `theo mã hàng`, `theo kho`, `theo khách hàng`, `theo ngân hàng`, `chi tiết`).
- Hệ thống thiếu:
  1. **Semantic Breakdown Compiler:** Bộ biên dịch xác định cho các truy vấn `Top N` / `GROUP BY` theo các chiều (Dimension) có sẵn trên 7 view `ai_views.*`.
  2. **Abstention Gate (Cổng từ chối thông minh):** Nếu câu hỏi yêu cầu chiều phân tích không tồn tại hoặc độ tương đồng Golden Query thấp mà không có LLM, hệ thống phải từ chối/làm rõ minh bạch thay vì trả nhầm con số tổng.

### Nguyên nhân 4: `Answer` và `run_synthesizer` đánh rơi kết quả nhiều dòng (`rows[1:]`) (`v2/app/agents/models.py:93-105`, `v2/app/agents/synthesizer.py:118-155`)
- Trong `synthesizer.py:120`:
  ```python
  first_row = rows[0]
  ```
  `run_synthesizer` chỉ đọc duy nhất dòng đầu tiên `rows[0]` để trích `figures` và tạo `summary`, bỏ qua hoàn toàn các dòng `rows[1..N]`.
- Model `Answer` (`v2/app/agents/models.py:93`) chưa có trường `table: list[dict[str, Any]] = Field(default_factory=list)`, mặc dù giao diện mới `v2/web/src/pages/ChatPage.tsx` đã hỗ trợ hiển thị bảng dữ liệu `answer.table`!

### Nguyên nhân 5: `explainer.py` gắn công thức KPI tổng đơn lẻ vào câu hỏi bảng `Top N`
- Khi người dùng hỏi bảng xếp hạng (`Top 10 mã hàng...`), việc hiển thị hộp `Công thức: SUM(total_value) WHERE record_type = 'balance'` của KPI tổng làm người dùng hiểu lầm rằng hệ thống chỉ tính tổng.

---

## 2. Đối chiếu Tham chiếu Kiến trúc (WrenAI & Vanna.ai Reference Pattern)

```text
[ Câu hỏi Người dùng ]
        │
        ▼
[ 1. Semantic Intent & Dimension Parser ]
   ├── Phát hiện: Scalar KPI | Multi-KPI Compare | Top-N / Group-By Dimension | Out-of-Scope
   ▼
[ 2. Enriched Prompt Context (Catalog + Mandatory Filters + Few-Shot Golden SQL) ]
   │
   ├──► [ 3A. Gemini Primary -> Gemini Fallback Chain ] (Few-shot anchored)
   │           │ (Nếu 503/Timeout hoặc Offline)
   │           ▼
   └──► [ 3B. Semantic Dimension Compiler & Golden Matcher ]
               ├── Khớp Top-N / Group-By Dimension hợp lệ -> Sinh SQL GROUP BY ... ORDER BY ... LIMIT N
               ├── Khớp Scalar Golden Query (similarity >= ngưỡng & KHÔNG có modifier Top-N/chi tiết)
               └── Còn lại -> [ ABSTENTION GATE ] (Trả thông báo làm rõ / quá tải minh bạch, KHÔNG đoán mò)
        │
        ▼
[ 4. AST Validator & Read-Only Executor ]
        │
        ▼
[ 5. Multi-Row & Scalar Synthesizer ]
   ├── Nếu 1 dòng (Scalar / Compare): Trích `figures` + câu tóm tắt số liệu chuẩn
   └── Nếu >1 dòng (Top-N / Breakdown): Đóng gói `answer.table` + tóm tắt Top đầu & tổng số dòng
```

---

## 3. Thiết kế Chi tiết 4 Hạng mục Nâng cấp

### 3.1. Đồng bộ Semantic Catalog & Mandatory Filters (`v2/db/catalog.yaml` & `v2/app/sql/context.py`)
1. Bổ sung đầy đủ các cột thực tế từ `v2/db/views.sql.j2` vào `v2/db/catalog.yaml`:
   - `ai_v_ton_kho`: ghi chú rõ quy tắc bắt buộc `WHERE record_type = 'balance'` khi tính tồn kho hiện tại; các chiều (`dimensions`): `product_code`, `product_name`, `warehouse_code`, `warehouse_name`, `product_category`; các chỉ số (`measures`): `SUM(total_value)`, `SUM(quantity)`.
   - `ai_v_cong_no`: bổ sung cột `rn`, `ending_debit_balance`, `ending_credit_balance`, `ending_balance`; quy tắc bắt buộc `WHERE rn = 1` khi lấy số dư công nợ hiện tại theo đối tác (`partner_code`, `partner_name`, `partner_group`).
   - `ai_v_no_vay`: bổ sung `rn`, `account_no`, `credit_balance`, `debit_balance`, `posting_date`, `contract_no`, `remaining_principal`; quy tắc phân biệt `record_type = 'credit_limit'`, `'loan_contract'`, `'collateral'`, `'ledger_balance'`.
   - `ai_v_tien_gui`: bổ sung `passbook_no`, `bank_code`, `original_amount`, `remaining_value`, `maturity_date`; quy tắc `WHERE is_active_at_cutoff = TRUE`.
2. Trong `format_catalog_markdown` (`v2/app/sql/context.py`): render thêm mục `**Quy tắc lọc bắt buộc (Mandatory Filters):**` và `**Ví dụ Golden SQL tương đồng (Few-shot):**` từ `ctx.golden_matches[:3]`.

### 3.2. Chuỗi Model Fallback + Semantic Breakdown Compiler & Abstention Gate (`v2/app/core/config.py`, `v2/app/sql/generator.py`)
1. **Chuỗi Model Fallback trong `GeminiSqlLLMClient`:**
   - Thêm cấu hình `llm_fallback_models: list[str] = ["gemini-2.5-flash", "gemini-2.0-flash"]` trong `Settings` (`v2/app/core/config.py`).
   - Khi `self.settings.llm_model` gặp lỗi mạng / `503` / `429`, tự động thử lần lượt các model trong `llm_fallback_models` trước khi chuyển sang `HeuristicGoldenSqlClient`.
   - Bơm top-3 `ctx.golden_matches` (câu hỏi + SQL mẫu) và `ctx.matched_kpis` vào prompt của Gemini để neo chuẩn cú pháp `ai_views.*`.
2. **Semantic Breakdown Compiler trong `HeuristicGoldenSqlClient`:**
   - Nhận diện câu hỏi dạng xếp hạng / phân nhóm (`top N`, `cao nhất`, `lớn nhất`, `nhiều nhất`, `theo mã hàng`, `theo sản phẩm`, `theo kho`, `theo khách hàng`, `theo nhà cung cấp`, `theo ngân hàng`):
     - **Tồn kho (`ai_v_ton_kho`):**
       - Theo mã hàng / sản phẩm (`mã hàng`, `sản phẩm`, `vật tư`, `mã tồn`):
         ```sql
         SELECT product_code, product_name, unit, SUM(quantity) AS quantity, SUM(total_value) AS total_value
         FROM ai_views.ai_v_ton_kho
         WHERE record_type = 'balance'
         GROUP BY product_code, product_name, unit
         ORDER BY total_value DESC NULLS LAST
         LIMIT :limit_n;
         ```
         *(Nếu hỏi "theo số lượng" thì `ORDER BY quantity DESC NULLS LAST`)*.
       - Theo kho (`theo kho`, `từng kho`, `kho nào`):
         ```sql
         SELECT warehouse_code, warehouse_name, COUNT(DISTINCT product_code) AS sku_count, SUM(quantity) AS quantity, SUM(total_value) AS total_value
         FROM ai_views.ai_v_ton_kho
         WHERE record_type = 'balance'
         GROUP BY warehouse_code, warehouse_name
         ORDER BY total_value DESC NULLS LAST
         LIMIT :limit_n;
         ```
     - **Công nợ (`ai_v_cong_no`):**
       - Top khách hàng phải thu (`phải thu`, `khách hàng`):
         ```sql
         SELECT partner_code, partner_name, SUM(ending_debit_balance) AS gia_tri_phai_thu, MAX(overdue_days) AS max_overdue_days
         FROM ai_views.ai_v_cong_no
         WHERE ar_ap_type = 'AR'
           AND partner_group IN ('Khách hàng', 'Khách hàng/ nhà cung cấp')
           AND rn = 1
         GROUP BY partner_code, partner_name
         HAVING SUM(ending_debit_balance) > 0
         ORDER BY gia_tri_phai_thu DESC NULLS LAST
         LIMIT :limit_n;
         ```
       - Top nhà cung cấp phải trả (`phải trả`, `nhà cung cấp`):
         ```sql
         SELECT partner_code, partner_name, SUM(ending_credit_balance) AS gia_tri_phai_tra
         FROM ai_views.ai_v_cong_no
         WHERE ar_ap_type = 'AP'
           AND partner_group IN ('Nhà cung cấp', 'Khách hàng/ nhà cung cấp')
           AND rn = 1
         GROUP BY partner_code, partner_name
         HAVING SUM(ending_credit_balance) > 0
         ORDER BY gia_tri_phai_tra DESC NULLS LAST
         LIMIT :limit_n;
         ```
     - **Nợ vay & Hạn mức / Tiền gửi theo ngân hàng (`ai_v_no_vay`, `ai_v_tien_gui`):**
       - Dư nợ / hạn mức theo ngân hàng (`ngân hàng` + `nợ vay` / `hạn mức` / `dư nợ`):
         ```sql
         SELECT bank_name, SUM(granted_limit) AS han_muc_duoc_cap, SUM(principal_balance) AS du_no_goc
         FROM ai_views.ai_v_no_vay
         WHERE record_type = 'credit_limit'
         GROUP BY bank_name
         ORDER BY du_no_goc DESC NULLS LAST
         LIMIT :limit_n;
         ```
       - Tiền gửi theo ngân hàng (`ngân hàng` + `tiền gửi`):
         ```sql
         SELECT bank_name, COUNT(*) AS so_hop_dong, SUM(deposit_amount) AS tong_tien_gui
         FROM ai_views.ai_v_tien_gui
         WHERE is_active_at_cutoff = TRUE
         GROUP BY bank_name
         ORDER BY tong_tien_gui DESC NULLS LAST
         LIMIT :limit_n;
         ```
3. **Abstention Gate khi không khớp Breakdown và không khớp Golden Query đủ tin cậy:**
   - Nếu câu hỏi chứa từ khóa yêu cầu chi tiết/phân nhóm ngoài khả năng của Heuristic (`top`, `chi tiết từng`, `danh sách`, `sắp xếp`, `theo từng`) mà không rơi vào các mẫu Breakdown hợp lệ ở trên (hoặc `top_match.similarity < 0.35`), `HeuristicGoldenSqlClient` trả về `SqlDraft(sql="", out_of_scope_reason="ABSTAIN_UNSUPPORTED_BREAKDOWN: ...")` thay vì ép trả về con số tổng `SUM(...)` của Golden Query!

### 3.3. Hỗ trợ Bảng Đa Dòng (`answer.table`) trong `Answer` & `run_synthesizer` (`v2/app/agents/models.py`, `v2/app/agents/synthesizer.py`, `v2/app/api/schemas.py`)
1. Thêm trường `table: list[dict[str, Any]] = Field(default_factory=list)` vào `Answer` (`v2/app/agents/models.py`) và schema trả về API nếu cần (`ChatPage.tsx` trên giao diện `shadcn/ui` đã đọc sẵn `answer.table`!).
2. Trong `run_synthesizer` (`v2/app/agents/synthesizer.py`):
   - Khi `len(rows) == 1`: giữ nguyên logic trích `figures` và câu tóm tắt 1 dòng như hiện tại (đảm bảo 100% tương thích ngược với 306 bài test cũ).
   - Khi `len(rows) > 1`:
     - Gán `table_rows = rows[:50]` vào `answer.table`.
     - Chỉ trích `figures` từ dòng đứng đầu (`Top 1`) với nhãn rõ ràng (ví dụ `"Top 1 — <tên mã hàng/đối tác>"`) và tạo câu tóm tắt liệt kê Top 3–5 dòng đầu tiên kèm tổng số dòng trả về (ví dụ: *"Theo số liệu từ hệ thống (chốt ngày 31/07/2026), truy vấn trả về 10 dòng. Đứng đầu là: 1. [Mã SP] — 12,45 tỷ VNĐ; 2. [Mã SP] — 9,80 tỷ VNĐ..."*).

---

## 4. Ràng buộc Tương thích Ngược (Backward Compatibility)
- Không làm thay đổi kết quả của bất kỳ câu hỏi nào trong **18 Golden Queries (`test_golden_queries_t2.py`)** hay **Benchmark dev/test hiện có (`test_sql_eval_dev.py`, `test_phase3_eval_e2e.py`)**.
- Mọi truy vấn sinh từ Semantic Breakdown Compiler vẫn đi qua `validate_and_rewrite_sql` (kiểm tra RBAC `allowed_views`, AST read-only, `LIMIT`).
