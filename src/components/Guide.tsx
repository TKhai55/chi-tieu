import { Search } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { normalizeText } from '../filters';
import { loadTheme } from '../theme';
import InstallPicture from './InstallPicture';

/** Topic ids that other screens can open the guide at (the "?" in each tab's header). */
export type GuideTopic =
  'start' | 'record' | 'budget' | 'stats' | 'card' | 'debt' | 'recurring' | 'sync' | 'backup' | 'install';

const GuideState = createContext<{ query: string; focus?: string }>({ query: '' });

const matches = (el: Element, query: string) =>
  normalizeText(el.textContent ?? '').includes(normalizeText(query.trim()));

/**
 * A picture of the app (public/guide, made by scripts/guide-shots.mjs with sample data), in
 * the light or dark version matching the app's look. Loaded only when its topic is opened.
 */
function Shot({ name, alt, tall }: { name: string; alt: string; tall?: boolean }) {
  const mode = loadTheme().mode;
  const src = (theme: 'light' | 'dark') => `/guide/${name}-${theme}.webp`;
  const img = (
    <img
      className={`guide-shot ${tall ? 'tall' : ''}`}
      src={src(mode === 'dark' ? 'dark' : 'light')}
      alt={alt}
      loading="lazy"
    />
  );
  if (mode !== 'system') return img;
  return (
    <picture>
      <source srcSet={src('dark')} media="(prefers-color-scheme: dark)" />
      {img}
    </picture>
  );
}

/** One question-and-answer block, folded until tapped; opened by a search hit or a "?" link. */
function Topic({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const { query, focus } = useContext(GuideState);
  const ref = useRef<HTMLDetailsElement>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    if (!query.trim()) {
      setHidden(false);
      return;
    }
    const hit = matches(el, query);
    setHidden(!hit);
    if (hit) el.open = true;
  }, [query]);
  useEffect(() => {
    if (focus !== id || !ref.current) return;
    ref.current.open = true;
    ref.current.scrollIntoView({ block: 'start' });
  }, [focus, id]);
  return (
    <details ref={ref} id={`guide-${id}`} className="guide-topic card" hidden={hidden}>
      <summary>{title}</summary>
      <div className="guide-body">{children}</div>
    </details>
  );
}

/** Short how-to for every part of the app, so nobody has to ask; searchable, accent-insensitive. */
export default function Guide({ focus }: { focus?: GuideTopic }) {
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    const topics = [...(box.current?.querySelectorAll('.guide-topic') ?? [])];
    setEmpty(!!query.trim() && !topics.some((t) => matches(t, query)));
  }, [query]);
  return (
    <GuideState.Provider value={{ query, focus }}>
      <label className="search-box guide-search">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          placeholder="Tìm trong hướng dẫn: thẻ, lương, nợ…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {empty && <p className="muted empty">Không thấy mục nào. Thử từ khác, ví dụ "thẻ", "lương", "nợ".</p>}
      <div className="guide" ref={box}>
        <Topic id="start" title="Bắt đầu">
          <p>
            Vào tab <strong>Tài khoản</strong>, nhập số dư hiện có của từng tài khoản (tiền mặt, ngân hàng, ví…). Từ đó
            chỉ cần ghi mỗi khoản chi, thu; số dư tự cập nhật.
          </p>
          <Shot name="accounts" alt="Tab Tài khoản: tổng tài sản, có thể chi và danh sách tài khoản" />
          <p>
            <strong>Cài đặt → Kỳ lương</strong>: chọn ngày nhận lương. Một kỳ tính từ ngày lương tới hôm trước kỳ lương
            sau.
          </p>
          <p>
            Có vàng: thêm tài khoản loại Đầu tư, ghi số chỉ. Khi muốn biết vàng đang giá bao nhiêu, bấm vào tài khoản →
            Cập nhật giá vàng, nhập giá mua vào 1 lượng (xem ở trang SJC hoặc tiệm vàng); app tính lại số dư và ghi phần lãi
            / lỗ.
          </p>
        </Topic>

        <Topic id="record" title="Ghi giao dịch">
          <ul>
            <li>
              Bấm <strong>+</strong> → chọn Chi / Thu / Chuyển / Vay nợ → nhập số tiền bằng bàn phím (gõ 45 là 45.000 đ,
              có cộng trừ nhân chia) → chọn danh mục và tài khoản.
              <Shot name="add" alt="Form thêm giao dịch với bàn phím nhập số tiền" tall />
            </li>
            <li>
              <strong>Mẫu nhanh</strong>: khoản hay lặp (cà phê, gửi xe…) ghi một chạm. Tạo ở Tuỳ chọn khác → Lưu làm
              mẫu nhanh.
              <Shot name="quick" alt="Hàng mẫu nhanh: Cà phê 45k, Gửi xe 5k, Ăn trưa 50k" />
            </li>
            <li>
              <strong>Gõ nhanh</strong> (ô trên Mẫu nhanh): "cà phê 45k momo", "lương 25tr vcb", "phở 60k hôm qua", "lẩu 500k thứ 6
              tuần trước", "điện 800k ngày 5", "+200k lì xì". App hiện sẽ ghi gì trước khi bấm gửi; sai thì bấm Sửa. Dán được cả tin nhắn biến động số dư của ngân hàng.
              <Shot name="quick-entry" alt="Ô gõ nhanh: cà phê 45k momo, bên dưới hiện Chi 45.000 đ · Cà phê/trà sữa · MoMo · hôm nay" />
            </li>
            <li>Vuốt trái một dòng để xoá; bấm vào để sửa, nhân bản hay lặp lại hằng tháng.</li>
            <li>
              <strong>Đi nước ngoài</strong>: Tuỳ chọn khác → Loại tiền (yên, baht, USD…), nhập số tiền và tỉ giá, app quy ra
              VND. App nhớ tỉ giá lần trước; trong một chuyến đi, lần ghi sau tự chọn sẵn loại tiền đó. Quẹt thẻ thì sửa tỉ
              giá theo sao kê cho khớp số VND bị trừ.
            </li>
            <li>
              Bấm nhãn kỳ (ví dụ "Kỳ lương hiện tại ▾") để xem theo tuần, tháng, năm, khoảng tuỳ chọn hoặc tất cả.
              <Shot name="range" alt="Menu chọn xem theo Kỳ lương, Tuần, Tháng, Năm, Tuỳ chọn, Tất cả" />
            </li>
          </ul>
        </Topic>

        <Topic id="budget" title="Budget: tuần này còn tiêu được bao nhiêu">
          <p>
            App lấy tiền ở các tài khoản dùng để tiêu, trừ các khoản sắp chi và định kỳ trước ngày lương, rồi chia đều
            cho các tuần còn lại. Tuần này tiêu ít thì tuần sau được nhiều hơn, và ngược lại.
          </p>
          <Shot name="week" alt="Thanh trên cùng: Có thể chi, Tuần này còn, Tuần sau" />
          <ul>
            <li>
              Mỗi ngày trong danh sách hiện "đã tiêu / mức ngày"; vượt mức thì chữ đỏ.
              <Shot name="day" alt="Tiêu đề ngày với mức ngày, khoản tiền nhà có nhãn đã dự tính" />
            </li>
            <li>
              Khoản có nhãn <em>đã dự tính, cố định, định kỳ, ngoài budget, từ dự phòng</em> không tính vào tiền tiêu
              hằng ngày (vẫn tính trong tổng chi).
            </li>
            <li>Tài khoản tiết kiệm, dự phòng: tắt "Dùng để chi tiêu" để không bị tính vào tiền tiêu.</li>
          </ul>
        </Topic>

        <Topic id="stats" title="Thống kê, xuất Excel">
          <ul>
            <li>Tab Thống kê: chi theo danh mục (bấm một mục để xem mục con), so với kỳ trước, khoản chi lớn nhất.</li>
            <li>Hàng trên cùng chọn Kỳ lương, Tháng, Năm hoặc Tuỳ chọn; biểu đồ bấm vào cột để xem kỳ / tháng đó.</li>
            <li>Chọn Năm để xem tổng kết năm: giữ lại bao nhiêu % thu nhập, tháng chi nhiều nhất, danh mục tốn nhất, so với năm trước.</li>
            <li>Xuất Excel (CSV): "Đang xem" hoặc "Toàn bộ", mở bằng Excel, Numbers, Google Sheets.</li>
          </ul>
        </Topic>

        <Topic id="card" title="Thẻ tín dụng, ví trả sau">
          <ul>
            <li>Tạo thẻ ở tab Tài khoản, chọn tài khoản dùng để trả thẻ, ngày chốt sao kê và hạn thanh toán.</li>
            <li>Quẹt thẻ: ghi khoản chi, "Trả bằng" chọn thẻ. Tiền tiêu được giảm ngay.</li>
            <li>Tài khoản trả thẻ không đủ tiền: Cần xử lý nhắc "Nạp tiền trả thẻ".</li>
            <li>
              Trả thẻ từ tài khoản dự phòng: app vẫn nhắc chuyển số đã quẹt vào đó, dù dự phòng đủ tiền. Tiền chuyển vào để
              trả thẻ không tính là tiết kiệm và không trừ Có thể chi lần nữa.
            </li>
            <li>
              Muốn lấy luôn tiền dự phòng trả khoản quẹt thẻ: bấm "Lấy từ dự phòng" trên lời nhắc, hoặc tick "Lấy tiền dự
              phòng … trả" khi ghi khoản chi. Khoản đó không trừ tiền tiêu và tính là rút từ dự phòng.
            </li>
            <li>Gần hạn: nhắc trả thẻ; hoặc vào thẻ → Trả thẻ bất cứ lúc nào.</li>
          </ul>
          <Shot name="card" alt="Thẻ tín dụng: đã dùng, hạn mức, sao kê và hạn thanh toán" />
        </Topic>

        <Topic id="debt" title="Vay nợ, chia bill">
          <ul>
            <li>
              Bấm + → Vay/nợ: Cho vay, Thu nợ, Đi vay, Trả nợ. Người mới thêm ngay trong form.
              <Shot name="debt" alt="Form Vay/nợ với các lựa chọn Cho vay, Thu nợ, Đi vay, Trả nợ" />
            </li>
            <li>
              Trả nợ cũ chưa ghi trong app: cứ ghi Trả nợ, app tự ghi bù khoản nợ cũ. Trả dư vì có lãi: chọn "Tiền lãi".
            </li>
            <li>Bạn bè trả tiền giùm: ghi khoản chi, "Trả bằng" chọn "… trả hộ".</li>
            <li>Ăn chung: ghi khoản chi → Tuỳ chọn khác → Chia bill.</li>
            <li>
              Gõ nhanh: "trả hộ Nam cơm 50k", "cho Nam vay 2tr" (bạn đưa tiền), "Nam trả hộ cơm 50k", "mượn Nam ăn trưa
              60k" (họ trả, bạn tiêu), "mượn tiền Nam 2tr", "Nam cho mượn 2tr". Người chưa có sổ nợ thì app mở sổ mới.
            </li>
            <li>
              Không đòi nữa (hoặc được người ta xoá nợ): Tài khoản → Nợ &amp; cho vay → bấm người → Không đòi nữa / Được
              xoá nợ.
            </li>
            <li>Nhập nhầm: bấm người → Sửa (tên, nợ từ trước) hoặc Xoá sổ (xoá luôn các giao dịch với người đó).</li>
          </ul>
        </Topic>

        <Topic id="recurring" title="Định kỳ, nhắc nhở, thông báo">
          <ul>
            <li>Tiền nhà, Netflix, hội viên năm…: khi ghi, Tuỳ chọn khác → Lặp lại (tuần, tháng, năm).</li>
            <li>
              Ô "Cần xử lý" ở tab Giao dịch gom mọi việc cần làm: định kỳ đến hạn, trả thẻ, nạp tiền, nhắc nợ.
              <Shot name="todo" alt="Ô Cần xử lý: nhắc nợ, nạp tiền trả thẻ, thanh toán thẻ, định kỳ đến hạn" />
            </li>
            <li>
              Thông báo (mặc định 8h sáng, đổi được giờ): Cài đặt → Thông báo (cần đăng nhập; iPhone cần mở app từ màn hình chính, iOS 16.4+).
            </li>
            <li>
              Có budget thì sáng thứ Hai báo tuần mới tiêu được bao nhiêu; tuần tiêu quá, hay một danh mục dùng tới 80% / vượt
              budget thì sáng hôm sau báo một lần.
            </li>
          </ul>
        </Topic>

        <Topic id="sync" title="Đồng bộ, mật khẩu dữ liệu, mã khôi phục">
          <ul>
            <li>
              Cài đặt → Tài khoản &amp; đồng bộ: đăng nhập Google hoặc email để dùng nhiều máy.
              <Shot name="sign-in" alt="Màn đăng nhập: Đăng nhập bằng Google hoặc email" />
            </li>
            <li>
              <strong>Mật khẩu dữ liệu</strong> mã hoá dữ liệu trước khi lên mây; không ai đọc được, kể cả người quản lý
              máy chủ. Mỗi máy mới nhập một lần.
            </li>
            <li>
              <strong>Mã khôi phục</strong> dùng khi quên mật khẩu dữ liệu. Hãy lưu nó riêng (Ghi chú, giấy…). Mất cả
              hai thì dữ liệu trên mây không mở được, nhưng dữ liệu trên máy vẫn còn.
            </li>
          </ul>
          <Shot name="data-password" alt="Tạo mật khẩu dữ liệu với danh sách điều kiện" tall />
          <Shot name="recovery" alt="Mã khôi phục với nút Sao chép và Lưu / chia sẻ" />
        </Topic>

        <Topic id="backup" title="Sao lưu, đổi máy, nhập từ Excel">
          <ul>
            <li>Có đăng nhập: đổi máy chỉ cần đăng nhập và nhập mật khẩu dữ liệu.</li>
            <li>
              Không đăng nhập: Cài đặt → Sao lưu → xuất file, lưu vào iCloud Drive / Google Drive; máy mới chọn Khôi
              phục.
              <Shot name="backup" alt="Màn sao lưu và khôi phục" />
            </li>
            <li>Thống kê → Xuất Excel để mở bằng Excel, Numbers, Google Sheets.</li>
            <li>
              Chuyển từ sổ Excel / app khác: Cài đặt → Sao lưu → <strong>Nhập từ Excel / CSV</strong>. Chọn file .xlsx, .csv
              (hoặc chép các ô rồi dán), kiểm tra cột, xem trước rồi bấm Nhập. Nhập lịch sử cũ thì để bật "Giữ nguyên số dư
              hiện tại". Lỡ tay thì bấm Hoàn tác ngay sau đó.
            </li>
          </ul>
        </Topic>

        <Topic id="install" title="Cài như app trên điện thoại">
          <ul>
            <li>iPhone: mở bằng Safari → nút Chia sẻ → Thêm vào MH chính.</li>
            <li>Android: mở bằng Chrome → menu ⋮ → Thêm vào màn hình chính.</li>
            <li>App tự cập nhật: tắt hẳn rồi mở lại là có bản mới.</li>
          </ul>
          <InstallPicture />
        </Topic>

        <h3 className="guide-section">Câu hỏi thường gặp</h3>
        <Topic id="faq-balance" title="Số dư trong app khác app ngân hàng?">
          <p>
            Thường do tiền lãi, phí hay một khoản chưa ghi. Vào tab Tài khoản → bấm tài khoản →{' '}
            <strong>Cập nhật số dư thực tế</strong>, nhập số đang thấy ở ngân hàng: app ghi phần chênh lệch (lãi là
            khoản thu, thiếu là khoản chi).
          </p>
        </Topic>
        <Topic id="faq-undo" title="Lỡ xoá một giao dịch?">
          <p>
            Ngay sau khi xoá có nút <strong>Hoàn tác</strong> ở cuối màn hình. Lỡ qua rồi thì ghi lại giao dịch đó (có
            thể chọn đúng ngày cũ).
          </p>
        </Topic>
        <Topic id="faq-red" title="Tiêu nhiều mà ngày không hiện đỏ?">
          <p>
            Ngày chỉ đỏ khi <strong>chi tiêu hằng ngày</strong> vượt mức của ngày. Tiền nhà, khoản sắp chi, định kỳ, chi
            từ tài khoản dự phòng (có nhãn nhỏ cạnh tên) không tính vào đó, dù vẫn tính trong tổng chi.
          </p>
        </Topic>
        <Topic id="faq-negative" title={'"Tuần này còn" bị âm?'}>
          <p>
            Tuần này đã tiêu quá phần được chia. Không sao: số tiền vượt được trừ dần vào các tuần sau cho tới ngày
            lương.
          </p>
        </Topic>
        <Topic id="faq-payday" title="Lương về sớm hoặc muộn hơn mọi khi?">
          <p>
            Cứ ghi khoản thu Lương như bình thường: app hỏi có tính kỳ mới từ ngày đó không. Hoặc bấm nhãn kỳ ("Kỳ lương
            hiện tại ▾") → Đổi ngày bắt đầu kỳ này.
          </p>
        </Topic>
        <Topic id="faq-phone" title="Đổi điện thoại hay cài lại app?">
          <p>
            Có đăng nhập: cài app trên máy mới, đăng nhập, nhập mật khẩu dữ liệu là đủ. Không đăng nhập: trước đó xuất
            file sao lưu (Cài đặt → Sao lưu), máy mới chọn Khôi phục.
          </p>
        </Topic>
        <Topic id="faq-forgot" title="Quên mật khẩu dữ liệu?">
          <p>
            Ở màn nhập mật khẩu, bấm <strong>Quên mật khẩu dữ liệu?</strong> → nhập mã khôi phục và mật khẩu mới. Không
            có mã khôi phục thì chọn tạo lại từ đầu: bản trên mây bị xoá và tải lên lại từ máy đang có dữ liệu.
          </p>
        </Topic>
        <Topic id="faq-notify" title="Không nhận được thông báo?">
          <ul>
            <li>Mở app từ biểu tượng ở màn hình chính (iPhone cần iOS 16.4 trở lên) và đã đăng nhập.</li>
            <li>Cài đặt của iPhone → Thông báo → Chi tiêu: bật Cho phép thông báo.</li>
            <li>Trong app: Cài đặt → Thông báo → Gửi thử. Vẫn không có thì Tắt rồi Bật lại.</li>
          </ul>
        </Topic>
        <Topic id="faq-privacy" title="Người khác có xem được dữ liệu của tôi không?">
          <p>
            Không. Mỗi tài khoản chỉ thấy dữ liệu của mình, và dữ liệu được mã hoá bằng mật khẩu dữ liệu trước khi lên
            mây: người quản lý app cũng chỉ thấy chuỗi đã mã hoá.
          </p>
        </Topic>
      </div>
    </GuideState.Provider>
  );
}
