# Chi tiêu

App ghi chép chi tiêu cá nhân bằng tiếng Việt, chạy trên web và cài được như app (PWA) lên iPhone,
Android, máy tính. Miễn phí, không quảng cáo; có thể chỉ dùng trên máy, hoặc đăng nhập để đồng bộ
giữa nhiều máy với **dữ liệu được mã hoá đầu-cuối**.

*English summary: [below](#english).*

## Tính năng

- **Giao dịch:** chi, thu, chuyển giữa các tài khoản (tiền mặt, ngân hàng, ví điện tử, tiết kiệm,
  đầu tư, thẻ tín dụng, ví trả sau); bàn phím tính tiền; mẫu nhanh một chạm; tìm kiếm không dấu.
- **Gõ nhanh:** "cà phê 45k momo", "lương 25tr vcb", "phở 60k hôm qua" hoặc dán tin nhắn biến động số dư;
  app đoán danh mục theo cách bạn từng ghi.
- **Ngoại tệ** khi đi nước ngoài (nhớ tỉ giá), **nhập từ Excel / CSV / Google Sheets**.
- **Kỳ lương:** chia theo ngày nhận lương (tự lùi khi rơi vào cuối tuần, lễ, Tết); xem theo kỳ, tuần,
  tháng, năm hoặc khoảng tuỳ chọn.
- **Budget theo tiền đang có:** "tuần này còn tiêu được bao nhiêu", mức tiêu từng ngày (ngày vượt hiện
  đỏ), khoản sắp chi, khoản định kỳ, nhóm cố định / linh hoạt / ngoài budget.
- **Thẻ tín dụng:** hạn mức, ngày sao kê, hạn trả, phí ví trả sau, nhắc nạp tiền vào tài khoản trả thẻ.
- **Vay nợ:** cho vay, đi vay, chia bill, người khác trả hộ, tiền lãi, xoá nợ, nhắc hẹn trả.
- **Sự kiện / chuyến đi, mục tiêu tiết kiệm, thống kê, tổng kết cuối kỳ và cuối năm, xuất Excel (CSV).**
- **Thông báo** vào giờ tự chọn (trả thẻ, định kỳ, lương, nợ, sổ tiết kiệm đáo hạn, tiền tiêu tuần mới, sắp
  vượt budget), nội dung được mã hoá trên máy.
- **Vàng:** ghi số chỉ trong tài khoản đầu tư, cập nhật giá để biết lãi / lỗ.
- **Trả góp thẻ tín dụng** (chia theo kỳ sao kê, phí góp tự ghi) và **sổ tiết kiệm có kỳ hạn** (nhắc đáo hạn, tính lãi).
- Chạy offline, sao lưu / khôi phục bằng file JSON.

## Dùng thử

<https://expense-app-62o.pages.dev> — dùng ngay không cần tài khoản, dữ liệu chỉ nằm trên máy của bạn.
Hướng dẫn cài từng bước (gửi cho người mới dùng): <https://expense-app-62o.pages.dev/cai-dat>.

## Dùng thế nào

- **Không cần tài khoản:** mở app, dùng luôn. Dữ liệu chỉ nằm trên máy đó (nên xuất file sao lưu định kỳ).
- **Cài như app:** iPhone mở bằng Safari → Chia sẻ → *Thêm vào MH chính*; Android mở bằng Chrome →
  *Thêm vào màn hình chính*.
- **Đồng bộ nhiều máy:** cần một bản app có cấu hình Firebase (xem *Tự host* bên dưới). Bản của tác giả
  chỉ mở đăng ký cho gia đình; muốn dùng đồng bộ, hãy tự host — miễn phí, khoảng 30 phút.

## Bảo mật và quyền riêng tư

- Mỗi tài khoản chỉ đọc / ghi được dữ liệu của chính mình (Firestore rules, cần email đã xác minh).
- **Mã hoá đầu-cuối:** giao dịch và cài đặt được mã hoá (AES-GCM 256) ngay trên máy bằng một khoá ngẫu
  nhiên; khoá này chỉ được lưu lên mây sau khi khoá lại bằng *mật khẩu dữ liệu* của người dùng
  (PBKDF2-SHA256, 600.000 vòng). Người quản lý project Firebase chỉ thấy chuỗi đã mã hoá. Quên mật khẩu
  dữ liệu thì bản trên mây không mở được (dữ liệu trên máy vẫn còn và tải lên lại được).
- Nội dung thông báo cũng được mã hoá bằng khoá chỉ có trên máy; máy chủ thông báo chỉ thấy ngày nhắc.
- App Check (reCAPTCHA) chặn script lạ dùng cấu hình công khai; đăng nhập chỉ chạy trên tên miền đã khai báo.
- Giới hạn: người deploy app về lý thuyết có thể sửa code. Mã hoá bảo vệ dữ liệu khỏi việc xem trên máy
  chủ, còn bạn vẫn cần tin bản app mình đang dùng — tự host là cách chắc nhất.

## Tự host (miễn phí)

Cần: tài khoản GitHub, Google (Firebase) và Cloudflare. Tất cả dùng gói miễn phí, không cần thẻ thanh toán.

1. **Fork** repo này.
2. **Firebase** (gói Spark): <https://console.firebase.google.com> → tạo project.
   - *Authentication* → bật **Google** và **Email/Password**.
   - *Firestore Database* → tạo (chọn vùng gần, ví dụ `asia-southeast1`) → tab *Rules* → dán nội dung
     `firestore.rules` → *Publish*.
   - *Project settings* → *Your apps* → thêm Web app → chép cấu hình vào `src/firebaseConfig.ts`.
3. **Cloudflare Pages:** <https://dash.cloudflare.com> → Workers & Pages → Create → Pages → kết nối repo
   đã fork. Build command `npm run build`, output `dist`, branch `main`. Ghi lại địa chỉ `*.pages.dev`.
4. **Nối hai bên:**
   - `src/firebaseConfig.ts`: `PROXIED_HOST` = địa chỉ `*.pages.dev` của bạn.
   - `functions/[[path]].js`: `FIREBASE_HOST` = `https://<project-id>.firebaseapp.com`.
   - Firebase → Authentication → Settings → *Authorized domains* → thêm địa chỉ `*.pages.dev`.
   - Google Cloud console (cùng project) → APIs & Services → Credentials → *Web client (auto created by
     Google Service)* → thêm *Authorized JavaScript origin* `https://<địa chỉ>.pages.dev` và
     *Authorized redirect URI* `https://<địa chỉ>.pages.dev/__/auth/handler`.
5. **App Check (khuyên dùng):** Google Cloud → Security → reCAPTCHA → tạo key (Website, tên miền của bạn)
   → Firebase → App Check → đăng ký app với key đó → điền `APP_CHECK_SITE_KEY`. Sau 1–2 ngày thấy toàn
   *Verified* thì bấm *Enforce* cho Cloud Firestore.
6. **Thông báo (tuỳ chọn):** Cloudflare Worker + KV, miễn phí.
   ```sh
   npx wrangler@4 login
   npx wrangler@4 kv namespace create PUSH          # chép id vào push/wrangler.toml
   # sửa APP_ORIGIN, FIREBASE_PROJECT_ID trong push/wrangler.toml
   node -e "crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']).then(async k=>{console.log(JSON.stringify(await crypto.subtle.exportKey('jwk',k.privateKey)));console.log(Buffer.from(await crypto.subtle.exportKey('raw',k.publicKey)).toString('base64url'))})"
   npx wrangler@4 secret put VAPID_PRIVATE_JWK -c push/wrangler.toml   # dán dòng JSON (khoá bí mật, đừng commit)
   npx wrangler@4 deploy -c push/wrangler.toml
   ```
   Dòng thứ hai (khoá công khai) điền vào `VAPID_PUBLIC_KEY`, địa chỉ Worker vào `PUSH_URL` trong
   `src/firebaseConfig.ts`. Bỏ trống `PUSH_URL` nếu không dùng thông báo.
7. Commit, Cloudflare tự build. Mở app → Cài đặt → Tài khoản & đồng bộ → đăng nhập → tạo mật khẩu dữ liệu.
8. **Giới hạn người dùng:** sau khi những người cần dùng đã tạo tài khoản, Firebase → Authentication →
   Settings → *User actions* → bỏ chọn *Enable create (sign-up)*. Cần thêm ai thì bật lại vài phút.

Không cần đồng bộ? Để trống `apiKey` trong `src/firebaseConfig.ts`: app chạy hoàn toàn trên máy, chỉ cần bước 3.

## Phát triển

Cần Node 22+.

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # unit test (Vitest)
npm run build      # kiểm tra kiểu + build vào dist/
npm run preview    # chạy bản build ở http://localhost:4173
```

- Thử trên điện thoại cùng Wi-Fi: `npm run dev -- --host`. Chế độ offline và cài như app cần HTTPS
  (bản đã deploy).
- Icon tạo bằng `node scripts/generate-icons.mjs`.
- Ảnh trong trang Hướng dẫn (`public/guide/`) chụp tự động từ app với dữ liệu mẫu: chạy `npm run dev` rồi
  `node scripts/guide-shots.mjs` (cần Google Chrome). Chạy lại khi giao diện đổi.
- `public/_headers`: trang và service worker không bị cache lâu, nên bản mới có ngay ở lần mở sau.
- Đồng bộ chỉ đọc phần thay đổi (mốc thời gian máy chủ + dấu xoá), đọc toàn bộ mỗi tuần một lần, để nằm
  trong hạn mức miễn phí của Firestore.
- File sao lưu (`chi-tieu-sao-luu-*.json`) chứa dữ liệu thật và đã được git bỏ qua.

## English

**Chi tiêu** ("spending") is a personal expense tracker built for Vietnam: the interface is Vietnamese only,
amounts are in VND, pay periods follow the salary day (moved off weekends, holidays and Tết), and quick
entry understands Vietnamese shorthand ("cà phê 45k momo") and Vietnamese bank balance messages.

- **Try it:** <https://expense-app-62o.pages.dev>. No account needed; data stays on your device.
- **Features:** expenses, income and transfers across accounts, credit cards (statements, due dates,
  instalments), debts and bill splitting, a weekly "money left" budget, goals, trips, stats, year review,
  gold holdings, foreign currency, Excel / CSV import and export, reminders by push notification.
- **Privacy:** optional sync through Firebase with **end-to-end encryption** (AES-GCM 256, key wrapped by a
  user password with PBKDF2-SHA256, 600,000 rounds); the server only stores ciphertext. Notification texts
  are encrypted on the device too.
- **Self-hosting** is free (Firebase Spark, Cloudflare Pages and Workers free tiers, no credit card). Follow
  *Tự host* above: the steps, file names and commands are the same in any language.
- **Stack:** Vite, React, TypeScript, Vitest; no UI or chart libraries.

## Giấy phép

[MIT](LICENSE): được dùng, sửa và chia sẻ tự do, chỉ cần giữ ghi chú bản quyền.
