// Uses the existing document language; no independent language preference.
(function () {
  "use strict";
  if (document.body.classList.contains("private-review"))
    try {
      document.documentElement.lang =
        localStorage.getItem("ui_language") === "vi" ? "vi" : "en";
    } catch (_) {}
  const vi = {
    "Saved to Library. You can review the result or generate another image.": "Đã lưu vào Thư viện. Bạn có thể xem kết quả hoặc tạo ảnh khác.",
    "Automatically save all AI results": "Tự động lưu tất cả kết quả AI",
    "Save every generated image as a full-size library version without confirmation.": "Lưu mọi ảnh được tạo thành phiên bản đầy đủ kích thước trong thư viện mà không cần xác nhận.",
    "Selected result": "Kết quả đã chọn",
    "Regenerate": "Tạo lại",
    "Compare": "So sánh",
    "Save preview size": "Lưu kích thước xem trước",
    "Photo toolbar: B selects the brush, E the eraser, P selects another person, R redraws a person rectangle, and V returns to viewing. Arrow keys navigate toolbar icons; Enter or Space activates a tool. On a person rectangle, arrow keys move it and Shift plus arrows resize it; Ctrl or Command makes finer changes. Escape finishes selection.": "Thanh công cụ ảnh: B chọn cọ, E chọn tẩy, P chọn người khác, R vẽ lại khung người và V quay về xem ảnh. Dùng phím mũi tên để chọn biểu tượng; Enter hoặc Space kích hoạt công cụ. Trên khung người, mũi tên di chuyển, Shift và mũi tên đổi kích thước; Ctrl hoặc Command điều chỉnh nhỏ hơn. Escape kết thúc chọn.",
    "Save enhanced image": "Lưu ảnh đã nâng cấp",
    "Save preview image": "Lưu ảnh xem trước",
    "Save enhanced image prepares and saves the selected result in one step.": "Lưu ảnh đã nâng cấp sẽ chuẩn bị và lưu kết quả đã chọn trong một bước.",
    "Saved image settings": "Cài đặt ảnh đã lưu",
    "Saved image version": "Phiên bản ảnh đã lưu",
    "Load settings": "Nạp cài đặt",
    "Recorded generation prompt": "Lời nhắc tạo ảnh đã ghi lại",
    "Seed (blank for random)": "Seed (để trống để chọn ngẫu nhiên)",
    "Each saved AI image keeps its generation settings on the server. Load a saved image version to reuse its source, prompts, seed and settings, then choose Restore Photo. Editing a loaded setting switches back to normal generation. Matching pixels also requires the same model weights and runtime. The recorded source must still be available.": "Mỗi ảnh AI đã lưu giữ cài đặt tạo ảnh trên máy chủ. Nạp phiên bản ảnh đã lưu để dùng lại ảnh nguồn, lời nhắc, seed và cài đặt, rồi chọn Khôi phục ảnh. Chỉnh cài đặt đã nạp sẽ chuyển về chế độ tạo ảnh thông thường. Kết quả giống từng điểm ảnh còn phụ thuộc vào cùng mô hình và môi trường chạy. Ảnh nguồn đã ghi lại phải còn tồn tại.",
    "Generated photos": "Ảnh đã tạo",
    "Photo workspace": "Không gian chỉnh ảnh",
    "Checking Generative AI availability…": "Đang kiểm tra dịch vụ AI tạo sinh…",
    "Generative AI is unavailable. Please try again when the service is online.": "Dịch vụ AI tạo sinh chưa sẵn sàng. Vui lòng thử lại khi dịch vụ hoạt động.",
    "Allow pose and composition changes": "Cho phép thay đổi tư thế và bố cục",
    "Output aspect ratio": "Tỷ lệ khung hình đầu ra",
    "Same as original": "Giống ảnh gốc",
    "Enable composition changes for new poses or framing. A different aspect ratio also allows reframing. The original upload is preserved. People and area selections identify subjects in the source photo. With pose or framing changes enabled, the AI follows those subjects and may also change pixels outside selected areas.": "Bật thay đổi bố cục để đổi tư thế hoặc khung hình. Tỷ lệ khác cũng cho phép đổi khung hình. Ảnh gốc được giữ nguyên. Vùng chọn xác định người hoặc chi tiết trong ảnh gốc. Khi đổi tư thế hoặc bố cục, AI theo đối tượng đó và có thể thay đổi cả phần ngoài vùng chọn.",
    "Negative prompt (optional)": "Yêu cầu loại trừ (tùy chọn)",
    "Use automatic restoration guidance": "Dùng hướng dẫn khôi phục tự động",
    "Enhancement settings": "Cài đặt nâng cấp ảnh",
    "Photo settings": "Cài đặt ảnh",
    "Output": "Đầu ra",
    "Photo details": "Chi tiết ảnh",
    "Help and Instructions": "Trợ giúp và hướng dẫn",
    "Restoring and saving": "Khôi phục và lưu ảnh",
    "Restore Photo": "Khôi phục ảnh",
    "Click Restore Photo to generate the selected number of images, one at a time. More images take longer. Select the closest match, then compare with the original.": "Nhấn Khôi phục ảnh để tạo lần lượt số ảnh đã chọn. Nhiều ảnh sẽ mất thêm thời gian. Chọn ảnh phù hợp nhất, rồi so sánh với ảnh gốc.",
    'Draw rectangle':'Vẽ khung chữ nhật',
    'Drag from one corner to the opposite corner on the original photo to draw a rectangle.':'Kéo từ một góc đến góc đối diện trên ảnh gốc để vẽ khung chữ nhật.',
    'Drag inside the rectangle to move it, or drag its bottom-right corner to resize.':'Kéo bên trong khung để di chuyển, hoặc kéo góc dưới bên phải để đổi kích thước.',
    "Choose Restore, Restore + Color, or Color Only above. Restore keeps monochrome photos monochrome. Color Only retains source detail and dimensions.":
      "Chọn Khôi phục, Khôi phục + Tô màu hoặc Chỉ tô màu ở trên. Khôi phục giữ ảnh đơn sắc. Chỉ tô màu giữ chi tiết và kích thước nguồn.",
    "Original capture saved. Preparing a separate copy…":
      "Đã lưu ảnh chụp gốc. Đang tạo bản sao chỉnh sửa…",
    "Prepared version saved. Original capture preserved.":
      "Đã lưu phiên bản chỉnh sửa. Giữ nguyên ảnh chụp gốc.",
    "Shared adjustments loaded.": "Đã nạp các điều chỉnh chung.",
    "Choose 1–20 photos.": "Chọn từ 1 đến 20 ảnh.",
    "Review before approval": "Kiểm tra trước khi duyệt",
    "Preferred version": "Phiên bản ưu tiên",
    Feedback: "Phản hồi",
    "Loading review…": "Đang tải đánh giá…",
    "Use Download to save this file.": "Dùng Tải xuống để lưu tệp.",
    "Sharing unavailable. Use Download.":
      "Không thể chia sẻ. Hãy tải tệp xuống.",
    Left: "Trái",
    Top: "Trên",
    Width: "Rộng",
    Height: "Cao",
    "Edit selected area (AI)": "Chỉnh sửa vùng chọn (AI)",
    "Repair damaged areas (LaMa)": "Sửa vùng hư hỏng (LaMa)",
    Action: "Thao tác",
    Restore: "Khôi phục",
    "Restore + Color": "Khôi phục + Tô màu",
    "Color Only": "Chỉ tô màu",
    "Color strength": "Cường độ màu",
    "Selected-area corrections": "Chỉnh sửa vùng chọn",
    "Selected correction": "Mô tả chỉnh sửa vùng chọn",
    "Person-specific instructions": "Hướng dẫn cho từng người",
    "Selected person": "Người được chọn",
    "Brush": "Cọ",
    "Feather": "Mềm mép",
    "Detect": "Phát hiện",
    "Previous generated photo": "Ảnh đã tạo trước",
    "Next generated photo": "Ảnh đã tạo tiếp theo",
    "Generated photos": "Ảnh đã tạo",
    "Start with a photo": "Bắt đầu với một ảnh",
    "No photo selected": "Chưa chọn ảnh",
    "Upload a photo to begin.": "Tải ảnh lên để bắt đầu.",
    "Upload photo": "Tải ảnh lên",
    "Upload a new photo to enhance": "Tải ảnh mới để nâng cấp",
    "Continue previous work": "Tiếp tục công việc trước",
    "Discard previous work": "Bỏ công việc trước",
    "Previous work options": "Tùy chọn công việc trước",
    "Area edit": "Chỉnh vùng",
    "People": "Người",
    "Select another person": "Chọn người khác",
    "Remove person selection": "Bỏ vùng chọn người",
    "Adjust rectangle": "Điều chỉnh khung",
    "Remove person": "Xóa người",
    "Approximate age": "Tuổi ước tính",
    Hair: "Tóc",
    "Mouth / teeth": "Miệng / răng",
    Clothing: "Trang phục",
    "Distinctive marks": "Đặc điểm nhận dạng",
    "Other facts or notes": "Thông tin hoặc ghi chú khác",
    "Reference photos — unavailable": "Ảnh tham chiếu — chưa khả dụng",
    "Draw a rectangle around each person. Details are facts you provide, not inferred traits. Generative results can change identity; review each face.":
      "Vẽ khung quanh từng người. Chi tiết do bạn cung cấp, không phải đặc điểm tự suy đoán. AI có thể thay đổi nhận dạng; hãy kiểm tra từng khuôn mặt.",
    "Source-only Klein and Qwen remain available. Additional reference conditioning and private deletion on the model server have not been verified. Reference uploads are disabled; no reference photo will be sent or stored.":
      "Klein và Qwen vẫn sử dụng được với ảnh nguồn. Chưa xác minh hỗ trợ ảnh tham chiếu và xóa dữ liệu riêng tư trên máy chủ mô hình. Chức năng tải ảnh tham chiếu bị tắt; không gửi hoặc lưu ảnh tham chiếu.",
    "Source detail and dimensions are preserved. Changing strength reuses the generated color.":
      "Giữ nguyên chi tiết và kích thước ảnh nguồn. Thay đổi cường độ sử dụng lại màu đã tạo.",
    "AI synthesizes details inside the mask. Review carefully; identity is not guaranteed. Without composition changes, pixels outside the selection are retained apart from feathering. With pose or framing changes, selections guide the AI and the whole image may change.":
      "AI tạo chi tiết trong vùng chọn. Kiểm tra kỹ; không đảm bảo giữ nguyên nhận dạng. Khi không đổi bố cục, điểm ảnh ngoài vùng chọn được giữ nguyên, trừ mép chuyển tiếp. Khi đổi tư thế hoặc khung hình, vùng chọn hướng dẫn AI và toàn ảnh có thể thay đổi.",
    "Batch restore": "Khôi phục hàng loạt",
    "Batch restoration": "Khôi phục hàng loạt",
    "Upload up to 20 photos. Review each completed result before approval and download.":
      "Tải tối đa 20 ảnh. Kiểm tra từng kết quả trước khi duyệt và tải xuống.",
    "Shared action": "Thao tác chung",
    Method: "Phương pháp",
    Standard: "Tiêu chuẩn",
    "Generative AI · Klein": "AI tạo sinh · Klein",
    "Generative AI · Qwen": "AI tạo sinh · Qwen",
    Instructions: "Hướng dẫn",
    "Use shared editor adjustments": "Dùng điều chỉnh chung từ trình sửa",
    "Source-specific masks, person regions and references are excluded from shared editor settings.":
      "Không áp dụng chung mặt nạ, vùng chọn người và ảnh tham chiếu của từng ảnh.",
    "Start batch": "Bắt đầu xử lý",
    "Cancel pending": "Hủy phần đang chờ",
    "Retry failed only": "Chỉ thử lại ảnh lỗi",
    "Download approved ZIP": "Tải ZIP ảnh đã duyệt",
    "Recover a batch": "Khôi phục phiên xử lý",
    "Choose a batch": "Chọn phiên xử lý",
    "View result": "Xem kết quả",
    "Approve result": "Duyệt kết quả",
    "Download approved result": "Tải kết quả đã duyệt",
    "Use shared action": "Dùng thao tác chung",
    "Prepare a scan": "Chuẩn bị ảnh quét",
    "Choose a capture": "Chọn ảnh chụp",
    "Camera (optional)": "Máy ảnh (tùy chọn)",
    "Top left": "Trên trái",
    "Top right": "Trên phải",
    "Bottom right": "Dưới phải",
    "Bottom left": "Dưới trái",
    Horizontal: "Chiều ngang",
    Vertical: "Chiều dọc",
    Rotate: "Xoay",
    "Additional crop on each edge": "Cắt thêm ở mỗi mép",
    "Preview preparation": "Xem trước chỉnh sửa",
    "Save prepared version": "Lưu phiên bản chỉnh sửa",
    "Keep the camera parallel to the photograph. Use even light without glare, fill the frame, and check fine detail. The original capture is preserved separately.":
      "Giữ máy ảnh song song với ảnh. Dùng ánh sáng đều, tránh lóa, chụp đầy khung và kiểm tra chi tiết. Giữ riêng ảnh chụp gốc.",
    "Drag the corners around the photograph. Use the corner sliders with a keyboard. Corners crop the surrounding surface.":
      "Kéo các góc quanh ảnh. Có thể dùng thanh trượt bằng bàn phím. Các góc loại bỏ phần nền xung quanh.",
    "Private review link": "Liên kết đánh giá riêng tư",
    "Only the selected original and saved result will be shared. Anyone with the link can view these snapshots until expiry or revocation.":
      "Chỉ chia sẻ ảnh gốc và kết quả đã chọn. Người có liên kết có thể xem bản sao này cho đến khi hết hạn hoặc bị thu hồi.",
    "Result version": "Phiên bản kết quả",
    "Expires in days": "Hết hạn sau (ngày)",
    "Allow anonymous votes and comments":
      "Cho phép bình chọn và nhận xét ẩn danh",
    "Create private link": "Tạo liên kết riêng tư",
    "Copy this private link": "Sao chép liên kết riêng tư",
    "Your review links and feedback": "Liên kết và phản hồi của bạn",
    "Revoke immediately": "Thu hồi ngay",
    "Current approved version": "Phiên bản hiện tại đã lưu",
    "Original upload": "Ảnh tải lên gốc",
    "Photo exports": "Xuất ảnh",
    "Saved version": "Phiên bản đã lưu",
    "Comparison exports contain both complete photographs with labels. Clean restored downloads remain available in the library.":
      "Ảnh so sánh gồm hai ảnh đầy đủ với nhãn. Có thể tải riêng ảnh khôi phục trong thư viện.",
    "Include website credit": "Ghi tên trang web",
    "Prepare comparison": "Tạo ảnh so sánh",
    "Download comparison PNG": "Tải PNG so sánh",
    "Share file": "Chia sẻ tệp",
    "Print-ready download": "Tải ảnh để in",
    "Print format": "Định dạng in",
    "Original aspect ratio": "Tỷ lệ ảnh gốc",
    "Print long edge (inches)": "Cạnh dài bản in (inch)",
    "Horizontal crop position": "Vị trí cắt ngang",
    "Vertical crop position": "Vị trí cắt dọc",
    "Preview print crop": "Xem trước vùng cắt để in",
    "Download print PNG": "Tải PNG để in",
    "Formats follow the photograph’s orientation. Reposition the crop, then preview to check faces and edges. Original aspect ratio is always available. Changing DPI metadata does not create detail; this export never enlarges pixels.":
      "Định dạng theo hướng của ảnh. Điều chỉnh vùng cắt rồi xem trước để kiểm tra khuôn mặt và mép ảnh. Luôn có tùy chọn tỷ lệ gốc. Đổi DPI không tạo thêm chi tiết; chức năng xuất này không phóng lớn điểm ảnh.",
    "Preview the selected crop to see its effective print resolution.":
      "Xem trước vùng cắt để biết độ phân giải in thực tế.",
    "Review the full crop before downloading.":
      "Kiểm tra toàn bộ vùng cắt trước khi tải.",
    "Private photo review": "Đánh giá ảnh riêng tư",
    Original: "Ảnh gốc",
    Result: "Kết quả",
    "No preference": "Không có ưu tiên",
    "Prefer original": "Chọn ảnh gốc",
    "Prefer result": "Chọn kết quả",
    "Optional feedback": "Phản hồi (tùy chọn)",
    "Send anonymous feedback": "Gửi phản hồi ẩn danh",
    "Feedback sent": "Đã gửi phản hồi",
    Close: "Đóng",
    "For example: make this blouse blue, or correct the mouth":
      "Ví dụ: đổi áo này thành màu xanh, hoặc sửa miệng",
    "Per-photo instructions (optional)": "Hướng dẫn cho từng ảnh (tùy chọn)",
    "Link created. Copy it to share. The link is shown only here.":
      "Đã tạo liên kết. Sao chép để chia sẻ. Liên kết chỉ hiển thị tại đây.",
    "Comparison ready. Both photographs retain their full framing.":
      "Ảnh so sánh đã sẵn sàng. Giữ đầy đủ khung của cả hai ảnh.",
    "Review perspective, rotation, and crop before saving.":
      "Kiểm tra phối cảnh, hướng xoay và vùng cắt trước khi lưu.",
    "This review link has expired or was revoked":
      "Liên kết đã hết hạn hoặc bị thu hồi",
    "Invalid review link": "Liên kết không hợp lệ",
  };
  const reverse = new Map(
    Object.entries(vi).map(([en, translation]) => [translation, en]),
  );
  const tracked = new Map(),
    attributes = new Map();
  let language = document.documentElement.lang;
  function translated(value) {
    const trimmed = value.trim();
    let result = vi[trimmed];
    if (!result && /^Photo \d+ · /.test(trimmed)) {
      result = trimmed
        .replace(/^Photo /, "Ảnh ")
        .replace("queued", "đang chờ")
        .replace("running", "đang xử lý")
        .replace("completed", "hoàn tất")
        .replace("failed", "lỗi")
        .replace("cancelled", "đã hủy")
        .replace("approved", "đã duyệt");
    }
    if (!result && trimmed.includes("effective PPI."))
      result = trimmed
        .replace("effective PPI.", "PPI thực tế.")
        .replace(
          "Low resolution: fine detail may look soft at this print size.",
          "Độ phân giải thấp: chi tiết có thể không rõ ở kích thước in này.",
        )
        .replace(
          "Moderate resolution: consider a smaller print for more detail.",
          "Độ phân giải trung bình: nên in nhỏ hơn để có chi tiết rõ hơn.",
        );
    if (!result && /^Link expires /.test(trimmed))
      result = trimmed.replace("Link expires ", "Liên kết hết hạn ");
    if (!result && /^Person \d+$/.test(trimmed))
      result = trimmed.replace("Person ", "Người ");
    if (!result && /^Saved v\d+$/.test(trimmed))
      result = trimmed.replace("Saved v", "Đã lưu v");
    return result ? value.replace(trimmed, result) : value;
  }
  const allowed = (n) =>
    n.parentElement?.closest(
      ".studio-tool-dialog,.rm-section,.private-review,#panelUpload",
    ) && !n.parentElement.closest("textarea,input,script,style");
  function visit(root) {
    if (root.nodeType === 3) {
      if (allowed(root) && reverse.has(root.data.trim()) && !tracked.has(root))
        tracked.set(root, {
          en: root.data.replace(
            root.data.trim(),
            reverse.get(root.data.trim()),
          ),
          last: root.data,
        });
      if (
        allowed(root) &&
        translated(root.data) !== root.data &&
        !tracked.has(root)
      )
        tracked.set(root, { en: root.data, last: root.data });
      return;
    }
    if (root.nodeType !== 1) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) visit(walker.currentNode);
    if (root.matches(".studio-tool-dialog,.private-review,.rm-section"))
      for (const node of root.querySelectorAll("[placeholder],[aria-label]"))
        for (const attr of ["placeholder", "aria-label"]) {
          const value = node.getAttribute(attr);
          if (value && translated(value) !== value) {
            if (!attributes.has(node)) attributes.set(node, {});
            attributes.get(node)[attr] = value;
          }
        }
  }
  function update() {
    const isVi = document.documentElement.lang === "vi";
    for (const [node, state] of tracked) {
      if (!node.isConnected) {
        tracked.delete(node);
        continue;
      }
      if (node.data !== state.last) {
        if (vi[node.data.trim()]) state.en = node.data;
        else {
          tracked.delete(node);
          continue;
        }
      }
      const next = isVi ? translated(state.en) : state.en;
      if (node.data !== next) node.data = next;
      state.last = next;
    }
    for (const [node, attrs] of attributes) {
      if (!node.isConnected) {
        attributes.delete(node);
        continue;
      }
      for (const [attr, value] of Object.entries(attrs))
        node.setAttribute(attr, isVi ? translated(value) : value);
    }
  }
  visit(document.body);
  update();
  let scheduled = false;
  new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes) visit(node);
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        language = document.documentElement.lang;
        update();
      });
    }
  }).observe(document.body, { childList: true, subtree: true });
  new MutationObserver(() => {
    if (language !== document.documentElement.lang) {
      language = document.documentElement.lang;
      visit(document.body);
      update();
    }
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["lang"],
  });
})();
