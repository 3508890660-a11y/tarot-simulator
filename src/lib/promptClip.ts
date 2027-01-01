/**
 * 提示词超长文本截断与省略告知（纯函数）：
 * 核心铁律/七维/术语表默认不截断；确需限长的长笔记按换行边界截断，并明确写出总字数与剩余字数，
 * 让模型知道「后面还有内容没给全」而不是把半句话当成全部设定硬猜。
 */
export function clipWithOmissionNote(text: string, maxChars: number, label: string, sectionKey: string, allowToolRead = true): string {
  const full = String(text || '').trim();
  if (full.length <= maxChars) return full;
  // 优先在不超过上限的最后一个换行处断行，避免把一句话从中间劈开
  let cut = full.lastIndexOf('\n', maxChars);
  if (cut < Math.floor(maxChars * 0.5)) cut = maxChars;
  const head = full.slice(0, cut).trimEnd();
  const remain = full.length - head.length;
  const howToRead = allowToolRead
    ? `需要后半部分可调用 read_project_sections 读取 sections:["${sectionKey}"]（配 maxChars/offset）`
    : `需要完整内容时请用户粘贴全文`;
  return `${head}\n…（省略提示：【${label}】全文共 ${full.length} 字，此处展示前 ${head.length} 字，后还有约 ${remain} 字未展示；${howToRead}）`;
}
