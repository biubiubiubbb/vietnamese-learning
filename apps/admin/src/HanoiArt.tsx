/** 与学习端同源的河内局部套色版画；后台按场景缩放，不覆盖工作区。 */
export default function HanoiArt({ className = 'admin-login-art' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 560 400" fill="none" aria-hidden="true">
      <path fill="#F1D994" d="M82 182C56 75 191 3 306 38c122-39 224 69 187 169 37 105-93 164-203 146-121 44-229-59-208-171Z" />
      <circle cx="422" cy="91" r="43" fill="#EBAA58" />
      <g stroke="#2E1F12" strokeWidth="3" strokeLinejoin="round">
        <path fill="#F8F0DD" d="m115 169 59-47 60 47v134H115V169Z" />
        <path fill="#BC573C" d="m105 168 69-55 70 55-10 14-60-43-59 43-10-14Z" />
        <path fill="#F4C68B" d="M136 200h76v103h-76z" />
        <path fill="#1F7770" d="M153 213h42v90h-42zM136 173h77v19h-77z" />
        <path fill="#FFF7E4" d="M270 129h117v175H270z" />
        <path fill="#D16B45" d="M262 128h133l-10-22H273l-11 22Z" />
        <path fill="#C9DDD0" d="M290 147h31v44h-31zm47 0h31v44h-31zM291 224h30v44h-30zm47 0h29v44h-29z" />
        <path stroke="#F8F0DD" d="M305 147v44m48-44v44m-48 33v44m48-44v44" />
        <path fill="#DEA568" d="M397 171h70v133h-70z" />
        <path fill="#246F66" d="M389 168h85v20h-85zM414 207h36v38h-36z" />
        <path fill="#F5D495" d="M94 304h395l-17 28H107l-13-28Z" />
        <path strokeLinecap="round" d="M65 338h424M92 355h365" />
      </g>
      <g stroke="#2E1F12" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path fill="#367E65" d="M63 301c-27-54 15-81 24-108 20 20 48 53 20 106l-44 2Z" />
        <path d="M85 302v-76m0 38-17-17m17 42 20-23" />
        <path fill="#367E65" d="M467 298c-8-43 25-58 21-84 30 17 42 52 13 84h-34Z" />
        <path d="M489 299v-57m0 31 17-15" />
      </g>
      <g transform="translate(235 290)" stroke="#2E1F12" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="52" cy="62" rx="66" ry="9" fill="#D3BD91" stroke="none" />
        <path fill="#FDF7E9" d="M28 7h47l-6 38c-2 14-31 14-34 0L28 7Z" />
        <path d="M75 14h9c19 0 16 25-5 25" />
        <path stroke="#B76A45" d="M43 0c-9-11 9-13 0-25m18 25c-9-11 9-13 0-25" />
        <path fill="#C89562" d="M28 7h47l-2 12H30l-2-12Z" />
        <path d="M15 58h75" />
      </g>
      <g fill="#2E1F12">
        <path d="m409 65 6 3 6-3-6 1-6-1Zm-27 15 5 3 5-3-5 1-5-1Z" />
      </g>
      <path d="M38 370c91-12 144 9 237 0s167-3 242 0" stroke="#B9472F" strokeWidth="2" strokeDasharray="3 9" strokeLinecap="round" />
    </svg>
  );
}
