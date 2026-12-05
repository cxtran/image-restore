function requestsColorization(prompt = '') {
  const text = prompt.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[,，]+/g, ' ');
  return text.split(/[.!?;\n]+/).some(sentence => {
    if (/\b(?:do not|don't|dont|never|without|no|khong|dung)\s+(?:add\s+)?(?:(?:some|natural|realistic|full)\s+){0,3}(?:colou?r\w*|to mau|them mau)\b/.test(sentence)) return false;
    return /\b(?:colou?ri[sz](?:ed?|ing|ation)|add\s+(?:(?:some|natural|realistic|full)\s+){0,3}colou?rs?|in\s+(?:full\s+)?colou?r|to mau|them mau)\b/.test(sentence);
  });
}

function requestsMonochrome(prompt = '') {
  return prompt.toLowerCase().split(/[.!?;\n]+/).some(sentence => {
    if (/\b(?:do not|don't|dont|never)\s+(?:make|convert|turn|use)\b/.test(sentence)) return false;
    return /\b(?:keep|make|convert|turn|use)\b[^.!?;\n]*\b(?:black[ -](?:and[ -])?white|monochrome|gr[ae]yscale)\b/.test(sentence) || /(?:giữ|giu)\s+(?:ảnh\s+|anh\s+)?(?:đen trắng|den trang)/.test(sentence);
  });
}

module.exports = { requestsColorization, requestsMonochrome };
