export default function render({ data, helpers }) {
  // 视图拿到 schema 校验后的 data；可以生成任何场景规则需要的 JS/HTML/CSS。
  // 返回完整 replaceString；需要 <script> 外壳时用 helpers.wrapScript。
  return helpers.wrapScript('window.__CARD_DATA__ = ' + helpers.json(data))
}
