# Shahidul Islam 博士面试练习

Junwei Zhang 的英文面试练习页。静态文件，可直接放到 GitHub Pages 项目站点。

打开 `index.html` 需要通过网站访问（GitHub Pages 或本地静态服务器）。不要用浏览器的语音合成。页面只播放两种声音：

- 内置 mp3：自然合成语音。英文美式 `en-US-AndrewNeural`，英文英式 `en-GB-RyanNeural`，中文 `zh-CN-YunxiNeural`。这不是真人录音。
- 你自己后来录下或上传的声音。某一句如果有你的声音，播放时用你的，不用内置文件。

题目和回答可以改、可以添加。方括号里的内容是待填的真实经历，页面故意留空。改过的句子不再使用原来的内置音频。

修改、新题目和你的录音保存在这台浏览器里。换设备时用页面上的「导出」和「导入」。导出文件同时包含文字和录音。

## 放到 GitHub Pages

仓库放在 `521-zjw` 下面，例如 `islam-interview`。Settings → Pages 选择 GitHub Actions，或使用仓库里的 `.github/workflows/pages.yml`。站点地址会是：

`https://521-zjw.github.io/islam-interview/`

资源都用相对路径，可以放在项目子路径下。

## 重新生成内置音频

`audio-manifest.json` 列出了每一句的 id、原文和声音名称。用这些声音重新生成 mp3 后，按清单里的 `file` 路径放进 `audio/`，并更新 `audio-map.js`。不要改用浏览器 `speechSynthesis`。
