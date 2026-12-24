const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function buildSlideshowEmail({name,url,message='',brandName='Photo Studio'}){
  const title=escape(name),link=escape(url),brand=escape(brandName);
  const note=message?`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;border-collapse:separate;"><tr><td bgcolor="#f2f6f8" style="padding:17px 20px;border-left:3px solid #4f8194;border-radius:0 8px 8px 0;"><p style="margin:0 0 8px;font-size:10px;font-weight:700;letter-spacing:1.2px;color:#617680;">A PERSONAL MESSAGE</p><p style="margin:0;font-size:15px;line-height:24px;color:#263d49;overflow-wrap:anywhere;">${escape(message).replace(/\r?\n/g,'<br>')}</p></td></tr></table>`:'';
  const html=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${title} — shared with you</title></head>
<body style="margin:0;padding:0;background-color:#edf2f5;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;">
<div style="display:none;font-size:1px;color:#edf2f5;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">A slideshow has been shared with you: ${title}. Open it without signing in.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#edf2f5"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="width:100%;max-width:600px;border:1px solid #dce5eb;border-radius:14px;border-collapse:separate;overflow:hidden;">
<tr><td bgcolor="#162d3a" style="padding:26px 28px;border-bottom:4px solid #83afbd;border-radius:13px 13px 0 0;"><p style="margin:0;color:#ffffff;font-size:21px;line-height:28px;font-weight:700;letter-spacing:-.3px;">${brand}</p><p style="margin:7px 0 0;color:#b4cbd6;font-size:9px;line-height:15px;letter-spacing:1.6px;">CREATE &nbsp;·&nbsp; ENHANCE &nbsp;·&nbsp; RESTORE</p></td></tr>
<tr><td style="padding:30px 28px 28px;">
<p style="margin:0 0 12px;color:#5d7d8c;font-size:10px;line-height:16px;font-weight:700;letter-spacing:1.5px;">SHARED WITH YOU</p>
<h1 style="margin:0 0 16px;color:#172e3b;font-size:28px;line-height:35px;font-weight:700;overflow-wrap:anywhere;word-break:break-word;">${title}</h1>
<p style="margin:0;color:#586e7a;font-size:15px;line-height:25px;">A slideshow is ready for you to enjoy.<br>Take a moment to view it whenever you like.</p>
${note}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 12px;"><tr><td align="center" bgcolor="#315f72" style="border-radius:8px;mso-padding-alt:14px 26px;"><a href="${link}" style="display:inline-block;padding:14px 26px;color:#ffffff;text-decoration:none;font-size:14px;line-height:20px;font-weight:700;border-radius:8px;">View slideshow &nbsp;→</a></td></tr></table>
<p style="margin:0;color:#728591;font-size:12px;line-height:20px;">No sign-in required. Just open and enjoy.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:28px;"><tr><td style="padding-top:20px;border-top:1px solid #e4ebef;"><p style="margin:0 0 7px;color:#728591;font-size:11px;line-height:18px;">If the button doesn't open, use this link:</p><a href="${link}" style="color:#315f72;font-size:11px;line-height:19px;text-decoration:underline;word-break:break-all;overflow-wrap:anywhere;">${link}</a></td></tr></table>
</td></tr></table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;"><tr><td align="center" style="padding:20px 12px 0;"><p style="margin:0;color:#69808e;font-size:11px;line-height:19px;">Shared through <strong>${brand}</strong></p><p style="margin:3px 0 0;color:#8b9ca6;font-size:10px;line-height:17px;">Photography, memories, and moments worth sharing.</p></td></tr></table>
</td></tr></table></body></html>`;
  const text=`${brandName}\n\nSHARED WITH YOU\n${name}\n\nA slideshow is ready for you to enjoy. View it whenever you like.\n\n${message?'A personal message:\n'+message+'\n\n':''}View slideshow:\n${url}\n\nNo sign-in required. Just open and enjoy.\n\nShared through ${brandName}.`;
  return {html,text};
}
module.exports={buildSlideshowEmail};
