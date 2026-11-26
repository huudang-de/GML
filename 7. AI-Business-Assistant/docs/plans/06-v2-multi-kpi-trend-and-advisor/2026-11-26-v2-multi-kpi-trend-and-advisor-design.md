# Gỗ Minh Long AI Business Assistant v2 — Multi-KPI Topic Correlation, TrendAnalyst & DecisionAdvisor Architecture Specification

- **Ngày:** 2026-11-26
- **Mục tiêu:**
  1. Phát triển cơ chế **Tự động Kết hợp & So sánh Đa KPI Cùng Chủ đề (Multi-KPI Topic Correlation)** tích hợp vào `TrendAnalystAgent`.
  2. Nâng cấp `DecisionAdvisorAgent` để ra quyết định dựa trên **tổ hợp nhiều KPI cùng chủ đề + chu kỳ mùa vụ ngành gỗ + CFO Playbooks (`SOP-01..04`)**.
  3. Cung cấp **5 Bài luận Mẫu Tham chiếu (Reference Diagnostic Essays)** cho 5 chủ đề quản trị cốt lõi (`D1..D5`) làm chuẩn ngôn ngữ phân tích của hệ thống.

---

## 1. Năm Bài luận Mẫu Tham chiếu Đa KPI theo Chủ đề (5 Reference Diagnostic Essays)

Các bài luận mẫu dưới đây định nghĩa chuẩn tư duy phân tích chéo giữa các KPI trong cùng một chủ đề nghiệp vụ của Gỗ Minh Long (thay vì chỉ đọc rời rạc từng con số).

### Bài luận mẫu 1 — Chủ đề D1 (Tín dụng & Đòn bẩy Tài chính): *"Nghịch lý Hạn mức Tín dụng, Dư địa Giải ngân & Trần Thế chấp (LTV)"*
- **Tổ hợp KPI kết hợp:** `ty_le_su_dung_han_muc` (Tỷ lệ sử dụng hạn mức) + `du_no_ngan_han` (Dư nợ ngắn hạn) + `han_muc_con_lai` (Hạn mức còn lại) + `ltv_ratio` (Tỷ lệ vay trên TSĐB) + `ty_le_no_tren_tong_nguon_von` (D/E).
- **Luận điểm phân tích mẫu:**
  > "Khi đánh giá rủi ro tín dụng ngắn hạn, việc chỉ nhìn riêng **Tỷ lệ sử dụng hạn mức (`91,82%`, vượt ngưỡng nghiêm trọng `>= 90%`)** là chưa đủ để ra quyết định điều hành. Hệ thống cần đặt chỉ số này cạnh **Dư nợ ngắn hạn hiện tại**, **Hạn mức còn lại khả dụng (`han_muc_con_lai`)** và **Hệ số LTV (`ltv_ratio`)**:
  > - Nếu `ty_le_su_dung_han_muc >= 90%` nhưng `ltv_ratio < 75%`, doanh nghiệp vẫn còn dư địa tài sản bảo đảm để đàm phán nâng hạn mức tín dụng ngắn hạn.
  > - Ngược lại, nếu cả `ty_le_su_dung_han_muc >= 90%` lẫn `ltv_ratio >= 80%`, cánh cửa vay thêm đã khép; giải pháp bắt buộc là ngừng giải ngân mới và thu hồi công nợ phải thu (`gia_tri_phai_thu`) để hạ dư nợ gốc."

### Bài luận mẫu 2 — Chủ đề D2 (Hàng Tồn kho & Chu kỳ Ván gỗ): *"Bẫy Tồn kho Ván cốt & Vòng quay Vốn lưu động theo Mùa vụ"*
- **Tổ hợp KPI kết hợp:** `gia_tri_hang_ton_kho` (Giá trị tồn kho) + `so_luong_hang_ton_kho` (Số lượng tồn) + `tong_ma_san_pham` (Số SKU tồn dương) + `ty_le_ton_kho_tren_doanh_thu` (Tồn kho / Doanh thu) + `vong_quay_hang_ton_kho` (Vòng quay tồn kho).
- **Luận điểm phân tích mẫu:**
  > "Giá trị hàng tồn kho ở mức **`341,69 tỷ VNĐ`** chỉ phản ánh quy mô vốn đang nằm trong kho, chưa cho biết hàng đang luân chuyển khỏe hay ứ đọng. Khi đối chiếu chéo với **Tỷ lệ tồn kho trên doanh thu (`ty_le_ton_kho_tren_doanh_thu`)**, **Số lượng mã SKU (`tong_ma_san_pham`)** và **Chu kỳ mùa vụ ngành gỗ**:
  > - Trong **Q2–Q3 (tháng 4–8)**, việc `gia_tri_hang_ton_kho` tăng đi kèm số lượng nhập ván cốt MDF/HDF phục vụ mùa cao điểm cuối năm là hợp lý nếu `ty_le_ton_kho_tren_doanh_thu < 3.0`.
  > - Nếu `gia_tri_hang_ton_kho` cao nhưng `vong_quay_hang_ton_kho < 1.0` hoặc `ty_le_ton_kho_tren_doanh_thu > 4.0`, vốn lưu động đang bị kẹt ở các mã bề mặt Melamine chậm luân chuyển — cần kích hoạt ngay kịch bản `SOP-04` (khuyến mãi xả hàng tồn trên 90 ngày và chuyển sang ép phủ theo đơn Make-to-Order)."

### Bài luận mẫu 3 — Chủ đề D3 (Công nợ Phải thu – Phải trả): *"Cân bằng Chiếm dụng Vốn Thương mại (AR vs. AP) & Tốc độ Thu hồi Nợ"*
- **Tổ hợp KPI kết hợp:** `gia_tri_phai_thu` (Phải thu khách hàng) + `gia_tri_phai_tra` (Phải trả nhà cung cấp) + `vong_quay_phai_thu_hien_tai` (Vòng quay phải thu tháng) + `tong_so_khach_hang` (Số khách hàng nợ) + `tong_so_hoa_don` (Số hóa đơn chưa tất toán).
- **Luận điểm phân tích mẫu:**
  > "So sánh tương quan giữa **Phải thu khách hàng (`36,33 tỷ VNĐ`)** và **Phải trả nhà cung cấp (`60,45 tỷ VNĐ`)** cho thấy chênh lệch ròng `-24,13 tỷ VNĐ` — tức doanh nghiệp đang tận dụng được nguồn vốn tín dụng thương mại từ nhà cung cấp nhiều hơn phần vốn bị khách hàng chiếm dụng. Tuy nhiên, cần kiểm tra đồng thời **Vòng quay phải thu hiện tại (`vong_quay_phai_thu_hien_tai`)** và **Tổng số khách hàng còn dư nợ (`tong_so_khach_hang`)**: nếu vòng quay phải thu rơi xuống dưới `1.5 vòng` trong khi nghĩa vụ phải trả nhà cung cấp đến hạn lớn, doanh nghiệp vẫn đối mặt rủi ro đứt gãy thanh khoản ngắn hạn."

### Bài luận mẫu 4 — Chủ đề D4 (Tiền gửi & Thanh khoản): *"Đệm Thanh khoản Tức thời & Hiệu quả Lãi suất Tiền gửi Có kỳ hạn"*
- **Tổ hợp KPI kết hợp:** `tien_va_tuong_duong_tien` (Tiền & tương đương tiền) + `tien_gui_co_ky_han` (Tiền gửi có kỳ hạn) + `lai_suat_tien_gui_binh_quan` (Lãi suất tiền gửi BQ) + `so_luong_hop_dong_tien_gui` (Số sổ tiền gửi).
- **Luận điểm phân tích mẫu:**
  > "Đánh giá sức khỏe thanh khoản cần nhìn tổng thể cả **Quỹ tiền mặt tức thời (`tien_va_tuong_duong_tien`)** lẫn **Khoản dự trữ sinh lời (`tien_gui_co_ky_han`)** và **Lãi suất tiền gửi bình quân (`lai_suat_tien_gui_binh_quan`)**:
  > - Khi `tien_va_tuong_duong_tien < 15 tỷ VNĐ` (ngưỡng nghiêm trọng) nhưng `tien_gui_co_ky_han` còn số dư lớn, Kế toán trưởng có thể chủ động tất toán hoặc cầm cố một phần sổ tiền gửi có lãi suất thấp để bổ sung thanh khoản mà không bị phạt quá hạn.
  > - Khi `tien_va_tuong_duong_tien > 30 tỷ VNĐ` và lãi suất tiền gửi bình quân thấp hơn lãi suất vay ngắn hạn (`SOP-02`), doanh nghiệp nên ưu tiên dùng tiền mặt dôi dư trả bớt nợ vay lãi suất cao thay vì gửi tiết kiệm lãi suất thấp."

### Bài luận mẫu 5 — Chủ đề D5 (Dòng tiền): *"Giải phẫu Dòng tiền Thuần từ Cán cân Thu – Chi Hoạt động"*
- **Tổ hợp KPI kết hợp:** `dong_tien_rong` (Dòng tiền thuần) + `dong_tien_vao` (Tổng dòng tiền thu vào) + `dong_tien_ra` (Tổng dòng tiền chi ra) + `tien_va_tuong_duong_tien` (Đệm tiền mặt cuối kỳ).
- **Luận điểm phân tích mẫu:**
  > "Một con số **Dòng tiền thuần (`dong_tien_rong`)** âm chỉ mới báo hiệu triệu chứng. Khi kết hợp với **Tổng dòng tiền thu vào (`dong_tien_vao`)**, **Tổng dòng tiền chi ra (`dong_tien_ra`)** và **Quỹ tiền và tương đương tiền (`tien_va_tuong_duong_tien`)**:
  > - Nếu `dong_tien_rong < 0` do `dong_tien_ra` tăng đột biến vào kỳ nhập nguyên liệu Q2–Q3 nhưng `dong_tien_vao` vẫn ổn định và `tien_va_tuong_duong_tien >= 30 tỷ VNĐ`, đây là thâm hụt mùa vụ có kiểm soát.
  > - Nếu `dong_tien_rong < -20 tỷ VNĐ` đi kèm `dong_tien_vao` sụt giảm và `tien_va_tuong_duong_tien < 15 tỷ VNĐ`, hệ thống phải lập tức kích hoạt `SOP-01` (Cash Crunch SOP): chiết khấu thu tiền sớm 1–1,5% và đàm phán giãn nợ nhà cung cấp ván thô."

---

## 2. Kiến trúc Kỹ thuật: Kết hợp Đa KPI Cùng Chủ đề + `TrendAnalyst` + `DecisionAdvisor`

### 2.1. Bản đồ Cụm KPI Cùng Chủ đề (`TOPIC_RELATED_KPIS`) có Kiểm soát RBAC
Khi người dùng hỏi về một `primary_kpi`, hệ thống tự động xác định tới **3 KPI liên quan mật thiết nhất trong cùng chủ đề (`D1..D5`)** và lọc qua `can_access_kpi(role, kpi_key)` để đảm bảo tuyệt đối không rò rỉ dữ liệu chéo vai trò (ví dụ `quan_ly_kho` chỉ thấy các KPI thuộc `ai_v_ton_kho`):

| Chủ đề | Khi hỏi KPI chính (`primary_kpi`) | Các KPI cùng chủ đề tự động kéo để so sánh (`related_kpis`) |
|---|---|---|
| **D1 — Tín dụng & Nợ vay** | `ty_le_su_dung_han_muc`, `du_no_ngan_han`, `han_muc_con_lai`, `han_muc_duoc_cap`, `ltv_ratio`, `ty_le_no_tren_tong_nguon_von`, `du_no_dai_han`, `han_muc_phe_duyet` | `du_no_ngan_han`, `ty_le_su_dung_han_muc`, `han_muc_con_lai`, `ltv_ratio`, `ty_le_no_tren_tong_nguon_von` *(lấy tối đa 3 KPI khác `primary_kpi`)* |
| **D2 — Hàng tồn kho** | `gia_tri_hang_ton_kho`, `so_luong_hang_ton_kho`, `tong_ma_san_pham`, `ty_le_ton_kho_tren_doanh_thu`, `vong_quay_hang_ton_kho`, `gia_tri_hang_nhap_khau` | `gia_tri_hang_ton_kho`, `so_luong_hang_ton_kho`, `tong_ma_san_pham`, `ty_le_ton_kho_tren_doanh_thu` |
| **D3 — Phải thu & Phải trả** | `gia_tri_phai_thu`, `gia_tri_phai_tra`, `vong_quay_phai_thu_hien_tai`, `vong_quay_phai_thu_nam`, `tong_so_hoa_don`, `tong_so_khach_hang` | `gia_tri_phai_thu`, `gia_tri_phai_tra`, `vong_quay_phai_thu_hien_tai`, `tong_so_khach_hang` |
| **D4 — Tiền gửi & Thanh khoản** | `tien_va_tuong_duong_tien`, `tien_gui_co_ky_han`, `so_luong_hop_dong_tien_gui`, `lai_suat_tien_gui_binh_quan`, `thu_nhap_lai_tien_gui` | `tien_va_tuong_duong_tien`, `tien_gui_co_ky_han`, `lai_suat_tien_gui_binh_quan`, `so_luong_hop_dong_tien_gui` |
| **D5 — Dòng tiền** | `dong_tien_rong`, `dong_tien_vao`, `dong_tien_ra` | `dong_tien_rong`, `dong_tien_vao`, `dong_tien_ra`, `tien_va_tuong_duong_tien` |

### 2.2. Mở rộng Model `Trend` & `TrendAnalystAgent` (`v2/app/agents/models.py`, `v2/app/agents/trend_agent.py`)
1. Thêm model `RelatedKpiMetric` vào `v2/app/agents/models.py`:
   ```python
   class RelatedKpiMetric(BaseModel):
       """Snapshot of a related KPI in the same topic cluster for cross-metric comparison."""
       kpi_key: str
       ten: str
       value: float
       unit: str
       level: Literal["binh_thuong", "canh_bao", "nghiem_trong"] = "binh_thuong"
   ```
   Và thêm trường `related_kpis: list[RelatedKpiMetric] = Field(default_factory=list)` vào `Trend`.
2. Trong `analyze_kpi_trend` (`v2/app/agents/trend_agent.py`):
   - Sau khi lấy chuỗi thời gian của `kpi_key`, gọi hàm `load_related_topic_kpis(primary_kpi=kpi_key, role=role, data_profile=data_profile, engine=active_engine)`:
     - Xác định danh sách KPI cùng chủ đề từ `TOPIC_RELATED_KPIS`.
     - Lọc qua `can_access_kpi(role, rel_key)`.
     - Lấy giá trị thực tế mới nhất của từng `rel_key` từ Golden Query tương ứng (`rel_def.golden_ref` qua `validate` + `execute_validated_sql`, hoặc `load_kpi_series` nếu không có `golden_ref`).
     - Đánh giá ngưỡng (`evaluate_kpi_threshold_level`) để gắn `level` (`binh_thuong` / `canh_bao` / `nghiem_trong`).
   - Bổ sung câu **Tương quan cùng chủ đề** vào `trend.summary_text`, ví dụ:
     > *"Tương quan chỉ số cùng chủ đề: Dư nợ ngắn hạn: 236,42 tỷ VNĐ; Hạn mức còn lại: 15,80 tỷ VNĐ; Tỷ lệ vay trên tài sản bảo đảm (LTV): 76,50% [Cảnh báo]."*
3. Trong `run_synthesizer` (`v2/app/agents/synthesizer.py`):
   - Đưa toàn bộ giá trị số của `trend_obj.related_kpis` vào `allowed_values` để bộ kiểm tra chống bịa số `M-08` (`verify_numerical_grounding`) cho phép nhắc tới các KPI liên quan trong phần tổng hợp!

### 2.3. Nâng cấp `DecisionAdvisorAgent` (`v2/app/agents/advisor.py`)
1. **Hỗ trợ `Decimal` & `_KPI_PREFERRED_COLUMNS`:**
   - Chấp nhận `isinstance(v, (int, float, Decimal))` khi đọc `sql_state["rows"]`, đồng thời ánh xạ tên cột SQL (`total_value -> gia_tri_hang_ton_kho`, `tong_tien_gui -> tien_gui_co_ky_han`, `du_no_goc -> du_no_ngan_han`...) về `kpi_values`.
2. **Hợp nhất `trend.related_kpis` vào `kpi_values` của Advisor:**
   - `run_advisor` đọc thêm `trend_state.get("related_kpis", [])` để nạp vào `kpi_values`.
   - Nhờ đó, khi người dùng hỏi 1 KPI (ví dụ `du_no_ngan_han` — vốn không có ngưỡng tĩnh riêng), nhưng chỉ số cùng chủ đề `ty_le_su_dung_han_muc` (`91,82%`) đang vượt ngưỡng `nghiem_trong`, `DecisionAdvisorAgent` **tự động phát hiện và đưa ra khuyến nghị hành động cho rủi ro hạn mức cùng chủ đề** cũng như kích hoạt đúng các `SOP-01..04` cần nhiều biến đầu vào!
3. **Đồng bộ `resolve_approved_action` với `cfo_playbooks.yaml` (`SOP-01..04`):**
   - Mở rộng `resolve_approved_action(kpi_key, level, text)` để tra cứu cả trong `business_rules.yaml` **lẫn** `cfo_playbooks.yaml` (cho cả mã `"SOP-01: Cash Crunch SOP"` lẫn `pb["kpi_key"]`), đảm bảo nút **"🎯 Tạo hành động"** trên giao diện tạo được Action hợp lệ cho mọi khuyến nghị từ Playbook.
4. **Dọn dẹp `llm_fallback_models` trong `v2/app/core/config.py`:**
   - Đặt `llm_fallback_models: list[str] = []` mặc định (vì `gemini-2.5-flash` và `gemini-2.0-flash` trả `404 NOT_FOUND` trên Google API hiện tại), vẫn cho phép cấu hình qua biến môi trường khi có model dự phòng hợp lệ.
