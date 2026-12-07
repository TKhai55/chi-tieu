/**
 * How to put the app on an iPhone home screen, drawn (Safari's own screens cannot be captured):
 * the Share button, then "Thêm vào MH chính", then the app's icon on the home screen.
 * Also used, as plain SVG, in public/cai-dat.html.
 */
export default function InstallPicture() {
  return (
    <svg
      className="install-picture"
      viewBox="0 0 360 170"
      role="img"
      aria-label="Safari: bấm Chia sẻ, chọn Thêm vào MH chính, biểu tượng Chi tiêu hiện trên màn hình chính"
    >
      <defs>
        <linearGradient id="install-accent" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0e9f74" />
          <stop offset="1" stopColor="#0b7fbf" />
        </linearGradient>
      </defs>
      {/* 1. Safari's bottom bar, Share highlighted */}
      <g transform="translate(6 18)">
        <rect width="104" height="132" rx="16" className="ip-phone" />
        <rect x="8" y="92" width="88" height="32" rx="8" className="ip-bar" />
        <circle cx="52" cy="108" r="13" fill="url(#install-accent)" />
        <path d="M52 101v11M47.5 105.5 52 101l4.5 4.5M46 109v6h12v-6" className="ip-icon-on" />
        <path d="M20 104l-4 4 4 4M84 104l4 4-4 4" className="ip-icon" />
        <text x="52" y="22" className="ip-num">
          1
        </text>
        <text x="52" y="44" className="ip-label">
          Bấm
        </text>
        <text x="52" y="62" className="ip-label">
          Chia sẻ
        </text>
      </g>
      {/* 2. The share sheet, "Thêm vào MH chính" highlighted */}
      <g transform="translate(128 18)">
        <rect width="104" height="132" rx="16" className="ip-phone" />
        <text x="52" y="22" className="ip-num">
          2
        </text>
        <rect x="8" y="34" width="88" height="20" rx="6" className="ip-bar" />
        <rect x="8" y="58" width="88" height="34" rx="8" fill="url(#install-accent)" />
        <text x="52" y="72" className="ip-row-on">
          Thêm vào
        </text>
        <text x="52" y="85" className="ip-row-on">
          MH chính
        </text>
        <rect x="80" y="66" width="10" height="10" rx="2" className="ip-plus" />
        <rect x="8" y="96" width="88" height="20" rx="6" className="ip-bar" />
      </g>
      {/* 3. The icon on the home screen */}
      <g transform="translate(250 18)">
        <rect width="104" height="132" rx="16" className="ip-phone" />
        <text x="52" y="22" className="ip-num">
          3
        </text>
        <rect x="30" y="42" width="44" height="44" rx="11" fill="url(#install-accent)" />
        <text x="52" y="71" className="ip-app">
          ₫
        </text>
        <text x="52" y="104" className="ip-label">
          Chi tiêu
        </text>
        <text x="52" y="122" className="ip-small">
          mở app từ đây
        </text>
      </g>
      <path d="M114 84h10M236 84h10" className="ip-arrow" />
    </svg>
  );
}
