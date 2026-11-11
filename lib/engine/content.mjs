import fs from 'node:fs'
import path from 'node:path'

const 引 = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n') + "'"
const 注释 = (s) => '/* ' + String(s).replace(/\*\//g, '* /') + ' */'
const 字符键序 = ['身高', '罩杯', '年龄', '背景故事', '梦域', '出自作品']

function 角色键(p, 字段们) {
  const 键 = []
  if (p.数据.界 !== undefined) 键.push('界')
  if (p.数据.世界 !== undefined) 键.push('世界')
  for (const f of 字段们) if (p.数据[f.名] !== undefined) 键.push(f.名)
  for (const k of 字符键序) if (p.数据[k] !== undefined) 键.push(k)
  for (const k of Object.keys(p.数据).sort()) {
    if (!键.includes(k) && k !== '立绘' && k !== '计数初始' && k !== '说明') 键.push(k)
  }
  return 键
}

function 角色值(v) {
  return Array.isArray(v) ? 引(v.join('·')) : (typeof v === 'number' ? String(v) : 引(v))
}

function 渲染自定义(字段们, 选项) {
  const 行 = ['  var 自定义 = {']
  字段们.forEach((f, i) => {
    行.push('    ' + f.名 + ': [')
    const 词们 = 选项[f.名] || []
    词们.forEach((w, j) => 行.push('      ' + 引(w) + (j < 词们.length - 1 ? ',' : '')))
    行.push('    ]' + (i < 字段们.length - 1 ? ',' : ''))
  })
  行.push('  };')
  return 行.join('\n')
}

function 渲染上限(字段们) {
  const 有 = 字段们.filter((f) => f.上限 === 1)
  if (!有.length) return '  var 上限 = {};'
  const 行 = ['  var 上限 = {']
  有.forEach((f, i) => 行.push('    ' + f.名 + ': true' + (i < 有.length - 1 ? ',' : '')))
  行.push('  };')
  return 行.join('\n')
}

function 渲染分组(名, 组们, 字段们) {
  const 行 = ['  var ' + 名 + ' = [']
  组们.forEach((g, i) => {
    const 们 = 字段们.filter((f) => f.组 === g.名).sort((a, b) => a.组内序 - b.组内序).map((f) => 引(f.名))
    行.push('    [' + 引(g.名) + ', [' + 们.join(', ') + ']]' + (i < 组们.length - 1 ? ',' : ''))
  })
  行.push('  ];')
  return 行.join('\n')
}

function 渲染墙行(名, 行们, 字段们) {
  const 行 = ['  var ' + 名 + ' = [']
  行们.forEach((w, i) => {
    const 们 = 字段们.filter((f) => f.墙行 === w.名).sort((a, b) => a.墙内序 - b.墙内序).map((f) => 引(f.名))
    行.push('    [' + 引(w.名) + ', [' + 们.join(', ') + ']]' + (i < 行们.length - 1 ? ',' : ''))
  })
  行.push('  ];')
  return 行.join('\n')
}

function 渲染标签(标签) {
  const 键们 = Object.keys(标签 || {})
  if (!键们.length) return '  var 标签 = {};'
  const 行 = ['  var 标签 = {']
  键们.forEach((k, i) => 行.push('    ' + k + ': [' + (标签[k] || []).map(引).join(', ') + ']' + (i < 键们.length - 1 ? ',' : '')))
  行.push('  };')
  return 行.join('\n')
}

function 渲染世界(世界) {
  const 条 = 世界 || []
  if (!条.length) return '  var 世界 = [];'
  const 行 = ['  var 世界 = [']
  条.forEach((w, i) => 行.push('    { 名: ' + 引(w.名) + ', 介: ' + 引(w.介) + ' }' + (i < 条.length - 1 ? ',' : '')))
  行.push('  ];')
  return 行.join('\n')
}

function 渲染梦域(梦域) {
  const 条 = 梦域 || []
  if (!条.length) return '  var 梦域 = [];'
  const 行 = ['  var 梦域 = [']
  条.forEach((w, i) => 行.push('    { 名: ' + 引(w.名) + ', 介: ' + 引(w.介) + ' }' + (i < 条.length - 1 ? ',' : '')))
  行.push('  ];')
  return 行.join('\n')
}

function 渲染造梦(造梦) {
  const 列 = (键, 条) => {
    const 行 = ['    ' + 键 + ': [']
    ;(条 || []).forEach((w, i) => 行.push('      { 名: ' + 引(w.名) + ', 介: ' + 引(w.介) + ' }' + (i < 条.length - 1 ? ',' : '')))
    行.push('    ]')
    return 行
  }
  const 场 = 列('场景', 造梦 && 造梦.场景), 玩 = 列('玩法', 造梦 && 造梦.玩法), 规 = 列('规则', 造梦 && 造梦.规则)
  return ['  var 造梦 = {', ...场.slice(0, -1), 场[场.length - 1] + ',', ...玩.slice(0, -1), 玩[玩.length - 1] + ',', ...规, '  };'].join('\n')
}

function 渲染身材(身材) {
  const 身高 = (身材 && 身材.身高) || {}
  const 杯 = (身材 && 身材.罩杯) || []
  const 行 = ['  var 身材 = {']
  行.push('    身高: { 最小: ' + 身高.最小 + ', 最大: ' + 身高.最大 + ', 默认: ' + 身高.默认 + ' },')
  行.push('    罩杯: [' + 杯.map(引).join(', ') + ']')
  行.push('  };')
  return 行.join('\n')
}

function 渲染卷标(卷标) {
  const 键们 = Object.keys(卷标 || {})
  if (!键们.length) return '  var 卷标 = {};'
  return '  var 卷标 = { ' + 键们.map((k) => k + ': ' + 引(卷标[k])).join(', ') + ' };'
}

function 渲染说明(说明) {
  const 引文 = 引(String((说明 && 说明.引) || ''))
  const 章们 = (说明 && 说明.章) || []
  const 问答们 = (说明 && 说明.问答) || []
  const 日志们 = (说明 && 说明.日志) || []
  const 章行 = 章们.map((c, i) => {
    const 条们 = (c.条 || []).map((t) => '[' + 引(t[0]) + ', ' + 引(t[1]) + ']').join(', ')
    return '    { 序: ' + 引(c.序) + ', 题: ' + 引(c.题) + ', 条: [' + 条们 + '] }' + (i < 章们.length - 1 ? ',' : '')
  })
  const 问行 = 问答们.map((q, i) => '    { 问: ' + 引(q.问) + ', 答: ' + 引(q.答) + ' }' + (i < 问答们.length - 1 ? ',' : ''))
  const 日行 = 日志们.map((l, i) => '    { 版: ' + 引(l.版) + ', 记: ' + 引(l.记) + ' }' + (i < 日志们.length - 1 ? ',' : ''))
  return ['  var 说明 = {', '    引: ' + 引文 + ',', '    章: [', ...章行, '    ],', '    问答: [', ...问行, '    ],', '    日志: [', ...日行, '    ]', '  };'].join('\n')
}

function 渲染悬浮球(球) {
  const 键们 = Object.keys(球 || {})
  if (!键们.length) return '  var 悬浮球 = {};'
  const 行 = ['  var 悬浮球 = {']
  键们.forEach((k, i) => {
    if (k === '字') 行.push('    /* 只在三张图都没有时当占位显示 */')
    行.push('    ' + k + ': ' + 引(球[k]) + (i < 键们.length - 1 ? ',' : ''))
  })
  行.push('  };')
  return 行.join('\n')
}

function 渲染角色对象(p, 字段们, { 主 }) {
  const 行 = ['    {']
  行.push('      id: ' + 引(p.id) + ',')
  行.push('      ' + (主 ? '姓名' : '名') + ': ' + 引(p.名) + ',')
  for (const k of 角色键(p, 字段们)) 行.push('      ' + k + ': ' + 角色值(p.数据[k]) + ',')
  行.push('    }')
  return 行.join('\n')
}

function 渲染预设条目(p, 字段们) {
  const 行 = []
  if (p.说明) 行.push('    ' + 注释(p.说明))
  行.push(渲染角色对象(p, 字段们, { 主: false }))
  return 行.join('\n')
}

function 渲染预设组(条目们) {
  const 行 = ['  var 预设 = [']
  条目们.forEach((文, i) => 行.push(文 + (i < 条目们.length - 1 ? ',' : '')))
  行.push('  ];')
  return 行.join('\n')
}

function 切两段(条目们) {
  const 总 = 条目们.reduce((n, s) => n + s.length + 1, 0)
  let 累 = 0, 切 = 0
  for (let i = 0; i < 条目们.length - 1; i++) {
    累 += 条目们[i].length + 1
    if (累 >= 总 / 2) { 切 = i + 1; break }
  }
  if (!切) 切 = Math.ceil(条目们.length / 2)
  return [条目们.slice(0, 切), 条目们.slice(切)]
}

function 渲染哆来咪(角色们, 字段们) {
  const 主 = 角色们.filter((p) => p.类 === '主角')
  if (主.length !== 1) throw new Error('内容数据应当恰好有 1 位主角，实际 ' + 主.length)
  const p = 主[0]
  const 行 = ['  var 哆来咪 = {']
  行.push('    id: ' + 引(p.id) + ',')
  行.push('    姓名: ' + 引(p.名) + ',')
  for (const k of 角色键(p, 字段们)) 行.push('    ' + k + ': ' + 角色值(p.数据[k]) + ',')
  行.push('  };')
  return 行.join('\n')
}

function 渲染计数初始(角色们) {
  const 有 = 角色们.filter((p) => p.数据.计数初始)
  if (!有.length) return '  var 计数初始 = {};'
  const 行 = ['  var 计数初始 = {']
  有.forEach((p, i) => {
    const 六 = Object.entries(p.数据.计数初始).map(([k, v]) => k + ': ' + v).join(', ')
    行.push('    ' + p.id + ': { ' + 六 + ' }' + (i < 有.length - 1 ? ',' : ''))
  })
  行.push('  };')
  return 行.join('\n')
}

function 渲染立绘(角色们) {
  const 全 = 角色们.map((p) => String(p.数据.立绘 || '')).filter(Boolean)
  let 基 = 全.length ? 全[0] : ''
  for (const u of 全) {
    let i = 0
    while (i < 基.length && i < u.length && 基[i] === u[i]) i++
    基 = 基.slice(0, i)
  }
  if (基.length < 12) 基 = ''
  const 行 = []
  if (基) 行.push('  var 图基 = ' + 引(基) + ';')
  行.push('  var 立绘 = {')
  角色们.forEach((p, i) => {
    const u = String(p.数据.立绘 || '')
    const 值 = (基 && u.indexOf(基) === 0) ? '图基 + ' + 引(u.slice(基.length)) : 引(u)
    行.push('    ' + p.id + ': ' + 值 + (i < 角色们.length - 1 ? ',' : ''))
  })
  行.push('  };')
  return 行.join('\n')
}

function 填模板(模板, 块) {
  let 文 = 模板
  for (const [名, 内容] of Object.entries(块)) {
    const 标 = '  /*@' + 名 + '@*/'
    if (!文.includes(标)) throw new Error('模板里找不到标记：' + 标)
    文 = 文.replace(标, 内容)
  }
  if (/\/\*@.+?@\*\//.test(文)) throw new Error('模板里还有没填的标记')
  return 文
}

export function renderContent(数据, templatesDir) {
  const 字段们 = [...数据.字段].sort((a, b) => a.词表序 - b.词表序)
  const 组们 = [...数据.分组].sort((a, b) => a.序 - b.序)
  const 墙行们 = [...数据.墙行].sort((a, b) => a.序 - b.序)
  const 角色们 = [...数据.角色].sort((a, b) => a.序 - b.序)
  const 杂 = 数据.杂项 || {}
  const 基础块 = {
    标签: 渲染标签(杂.标签), 自定义: 渲染自定义(字段们, 数据.选项), 上限: 渲染上限(字段们),
    分组: 渲染分组('分组', 组们, 字段们), 墙行: 渲染墙行('墙行', 墙行们, 字段们),
    世界: 渲染世界(杂.世界), 梦域: 渲染梦域(杂.梦域), 造梦: 渲染造梦(杂.造梦),
    身材: 渲染身材(杂.身材), 哆来咪: 渲染哆来咪(角色们, 字段们), 卷标: 渲染卷标(杂.卷标),
    计数初始: 渲染计数初始(角色们), 立绘: 渲染立绘(角色们), 悬浮球: 渲染悬浮球(杂.悬浮球),
    说明: 渲染说明(杂.说明),
  }
  const 预设条目们 = 角色们.filter((p) => p.类 === '预设').map((p) => 渲染预设条目(p, 字段们))
  const [组1, 组2] = 切两段(预设条目们)
  const 读模板 = (名) => fs.readFileSync(path.join(templatesDir, 名), 'utf8').replace(/\r\n/g, '\n')
  const 基础 = 填模板(读模板('模板.txt'), 基础块)
  const 预设1 = 填模板(读模板('模板-预设.txt'), { 预设: 渲染预设组(组1) })
  const 预设2 = 填模板(读模板('模板-预设.txt'), { 预设: 渲染预设组(组2) })
  return { 基础, 预设1, 预设2, 统计: { 字段: 字段们.length, 选项: Object.values(数据.选项).flat().length, 角色: 角色们.length } }
}

export function checkContent(数据) {
  const 错 = []
  const 组 = 数据.分组 || [], 行 = 数据.墙行 || [], 字段 = 数据.字段 || []
  const 选项 = 数据.选项 || {}, 角色 = 数据.角色 || [], 杂项 = 数据.杂项 || {}
  const 组名 = new Set(组.map((g) => g.名))
  const 行名 = new Set(行.map((w) => w.名))
  const 重 = (arr, k) => [...new Set(arr.map((x) => x[k]).filter((v, i, a) => a.indexOf(v) !== i))]
  if (!组.length) 错.push('分组是空的')
  if (!行.length) 错.push('墙行是空的')
  if (!字段.length) 错.push('字段是空的')
  if (重(组, '名').length) 错.push('分组重名：' + 重(组, '名').join('、'))
  if (重(行, '名').length) 错.push('墙行重名：' + 重(行, '名').join('、'))
  if (重(字段, '名').length) 错.push('字段重名：' + 重(字段, '名').join('、'))
  if (重(字段, '词表序').length) 错.push('词表序重了')
  for (const w of 行) {
    const 序们 = 字段.filter((f) => f.墙行 === w.名).map((f) => f.墙内序)
    if (new Set(序们).size !== 序们.length) 错.push('墙行「' + w.名 + '」里的墙内序重了')
  }
  const 字段名 = new Set(字段.map((f) => f.名))
  const 组内 = new Set()
  for (const f of 字段) {
    if (!f.名) 错.push('字段缺名')
    if (!组名.has(f.组)) 错.push('字段「' + f.名 + '」的组不存在：' + f.组)
    if (f.墙行 !== null && f.墙行 !== undefined && !行名.has(f.墙行)) 错.push('字段「' + f.名 + '」的墙行不存在：' + f.墙行)
    if (f.墙行 && !Number.isInteger(f.墙内序)) 错.push('字段「' + f.名 + '」有墙行却没有墙内序')
    if (!f.墙行 && f.墙内序 !== null && f.墙内序 !== undefined) 错.push('字段「' + f.名 + '」没有墙行却有墙内序')
    if (!Number.isInteger(f.词表序)) 错.push('字段「' + f.名 + '」的词表序不是整数')
    if (!Number.isInteger(f.组内序)) 错.push('字段「' + f.名 + '」的组内序不是整数')
    if (f.上限 !== 0 && f.上限 !== 1) 错.push('字段「' + f.名 + '」的上限不是 0/1')
    const 键 = f.组 + '/' + f.组内序
    if (组内.has(键)) 错.push('组内序重了：' + 键); else 组内.add(键)
  }
  for (const f of 字段) {
    const 词们 = 选项[f.名]
    if (!Array.isArray(词们) || !词们.length) { 错.push('字段「' + f.名 + '」没有词'); continue }
    if (词们.some((w) => typeof w !== 'string' || !w.trim())) 错.push('字段「' + f.名 + '」有空词或非字符串')
    if (new Set(词们).size !== 词们.length) 错.push('字段「' + f.名 + '」有重词')
  }
  for (const k of Object.keys(选项)) if (!字段名.has(k)) 错.push('选项表里有不存在的字段：' + k)
  const ids = 角色.map((p) => p.id)
  if (!角色.length) 错.push('角色是空的')
  if (new Set(ids).size !== ids.length) 错.push('角色 id 重了：' + ids.join('、'))
  if (角色.filter((p) => p.类 === '主角').length !== 1) 错.push('主角必须恰好一个')
  if (重(角色, '序').length) 错.push('角色序重了')
  for (const p of 角色) {
    if (!/^[a-z][a-z0-9]*$/.test(String(p.id || ''))) 错.push('角色 id 不合法：' + p.id)
    if (!p.名) 错.push('角色「' + p.id + '」缺名字')
    if (p.类 !== '主角' && p.类 !== '预设') 错.push('角色「' + p.id + '」的类不对：' + p.类)
    if (!p.数据 || typeof p.数据 !== 'object' || Array.isArray(p.数据)) { 错.push('角色「' + p.id + '」的数据不是对象'); continue }
    for (const f of 字段) {
      const v = p.数据[f.名]
      if (v === undefined) continue
      if (!Array.isArray(v)) { 错.push('角色「' + p.id + '」的「' + f.名 + '」不是数组'); continue }
      if (v.some((w) => typeof w !== 'string' || !w.trim())) 错.push('角色「' + p.id + '」的「' + f.名 + '」有空词')
      if (new Set(v).size !== v.length) 错.push('角色「' + p.id + '」的「' + f.名 + '」有重词')
      const 词表 = 选项[f.名] || []
      const 选 = v.filter((w) => 词表.includes(w)).length
      if (f.上限 === 1 && 选 > 1) 错.push('角色「' + p.id + '」的「' + f.名 + '」词表项超上限（' + 选 + ' > 1）')
    }
    for (const k of ['界', '世界', '身高', '罩杯', '年龄', '背景故事', '梦域', '出自作品', '立绘']) {
      if (p.数据[k] !== undefined && typeof p.数据[k] !== 'string') 错.push('角色「' + p.id + '」的「' + k + '」不是字符串')
    }
    if (p.数据.计数初始 !== undefined) {
      if (!p.数据.计数初始 || typeof p.数据.计数初始 !== 'object' || Array.isArray(p.数据.计数初始)) 错.push('角色「' + p.id + '」的计数初始不是对象')
      else for (const [k, v] of Object.entries(p.数据.计数初始)) if (typeof v !== 'number') 错.push('角色「' + p.id + '」的计数「' + k + '」不是数字')
    }
  }
  for (const k of ['标签', '世界', '梦域', '造梦', '身材', '卷标', '悬浮球', '说明']) if (杂项[k] === undefined) 错.push('杂项缺「' + k + '」')
  if (杂项.标签) for (const [k, v] of Object.entries(杂项.标签)) if (!Array.isArray(v) || !v.length) 错.push('标签「' + k + '」是空的')
  if (杂项.世界 && (!Array.isArray(杂项.世界) || !杂项.世界.length)) 错.push('世界表是空的')
  if (杂项.梦域 && (!Array.isArray(杂项.梦域) || !杂项.梦域.length)) 错.push('梦域表是空的')
  if (Array.isArray(杂项.梦域)) for (const w of 杂项.梦域) if (!w || typeof w.名 !== 'string' || !w.名.trim() || typeof w.介 !== 'string') 错.push('梦域表每一条都要有「名」和「介」')
  if (杂项.造梦) for (const k of ['场景', '玩法', '规则']) {
    const 条 = 杂项.造梦[k]
    if (!Array.isArray(条) || !条.length) { 错.push('造梦·' + k + ' 是空的'); continue }
    for (const w of 条) if (!w || typeof w.名 !== 'string' || !w.名.trim() || typeof w.介 !== 'string' || !w.介.trim()) 错.push('造梦·' + k + ' 每一条都要有「名」和「介」')
    if (new Set(条.map((w) => w.名)).size !== 条.length) 错.push('造梦·' + k + ' 有重名')
  }
  if (杂项.身材) {
    const 身高 = 杂项.身材.身高 || {}
    if (!Number.isInteger(身高.最小) || !Number.isInteger(身高.最大) || !Number.isInteger(身高.默认)) 错.push('身材.身高 的三个值必须都是整数')
    else if (!(身高.最小 < 身高.默认 && 身高.默认 < 身高.最大)) 错.push('身材.身高 不满足 最小 < 默认 < 最大')
    const 罩杯 = 杂项.身材.罩杯
    if (!Array.isArray(罩杯) || !罩杯.length) 错.push('身材.罩杯 是空的')
    else if (new Set(罩杯).size !== 罩杯.length) 错.push('身材.罩杯 有重档')
  }
  if (杂项.卷标 && typeof 杂项.卷标 !== 'object') 错.push('卷标不是对象')
  if (杂项.悬浮球 && typeof 杂项.悬浮球 !== 'object') 错.push('悬浮球不是对象')
  const 说明 = 杂项.说明
  if (!说明 || typeof 说明 !== 'object') 错.push('杂项缺「说明」')
  else {
    if (!String(说明.引 || '').trim()) 错.push('说明·引子是空的')
    if (!Array.isArray(说明.章) || !说明.章.length) 错.push('说明·章是空的')
    else 说明.章.forEach((c, i) => {
      if (!String(c.题 || '').trim()) 错.push('说明·第 ' + (i + 1) + ' 章没有题')
      if (!Array.isArray(c.条) || !c.条.length) 错.push('说明·第 ' + (i + 1) + ' 章没有条目')
    })
    if (!Array.isArray(说明.问答)) 错.push('说明·问答不是数组')
    else 说明.问答.forEach((q, i) => { if (!String(q.问 || '').trim() || !String(q.答 || '').trim()) 错.push('说明·第 ' + (i + 1) + ' 条问答缺问或缺答') })
    if (!Array.isArray(说明.日志)) 错.push('说明·日志不是数组')
  }
  return 错
}
