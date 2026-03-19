# 书签清理助手（Bookmark Cleaner）

这是一个 Chrome 浏览器扩展，用于扫描书签、识别失效链接与重复 URL，并提供清晰的可视化状态和清理工具。

## 功能亮点

- 扫描全部书签并标记状态：有效 / 失效 / 可疑
- 同目录重复自动清理（可选）
- 跨目录重复标记提示
- 支持“手动标记有效”的白名单缓存
- 失效链接支持指数退避重试
- 多级目录树 + 可折叠结构
- 结果按“目录 + 状态”分组展示
- 支持 CSV / JSON 导出

## 截图

请将截图放在 `screenshots/` 目录并在此处添加引用，例如：

![仪表盘](screenshots/dashboard.svg)
![白名单管理](screenshots/whitelist.svg)

## 本地安装

1. 打开 Chrome，进入 `chrome://extensions`
2. 打开右上角 **开发者模式**
3. 点击 **加载已解压的扩展程序**
4. 选择目录：`bookmark-cleaner-extension`

## 使用方式

1. 点击扩展图标打开仪表盘
2. 点击 **开始扫描**
3. 通过筛选查看“失效 / 可疑 / 重复”
4. 点击 **重试失败** 进行二次验证
5. 对误判链接点击 **标记有效**，进入白名单
6. 可导出 CSV / JSON 报告

## 白名单管理

- 支持手动添加、批量导入、批量导出
- 可批量移除或一键清空
- 白名单将覆盖检测结果，确保误判链接不再被标记为失效

## 准确性说明

部分站点会拒绝 HEAD 或产生 CORS `opaque` 响应，插件采取：

- HEAD + GET 双阶段检测
- 对“可疑/失效”执行指数退避重试
- 手动白名单覆盖

## 项目结构

```
bookmark-cleaner-extension/
  background.js
  manifest.json
  icons/
  dashboard/
    index.html
    styles.css
    app.js
```

## 权限说明

- `bookmarks`：读取/删除书签
- `storage`：保存设置和白名单
- `tabs`：打开仪表盘和书签
- `host_permissions` `<all_urls>`：检测 URL 可用性

## License

MIT
