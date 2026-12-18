# 点到
需要 Node.js 24.2+ 和 npm。在项目目录运行 bash start.sh，自动安装、测试、构建并启动。Windows 可用 Git Bash。手机与电脑连接同一可信 Wi-Fi，允许访问 TCP 3000，打开终端显示的教师网址，创建课程，将二维码投屏。多网卡可运行 PUBLIC_URL=http://192.168.1.10:3000 bash start.sh 指定电脑实际地址。本地数据在 attendance.sqlite，请做好备份。

教师网址 # 后的随机串是管理凭据，妥善收藏，请勿投屏地址栏或分享。学生仅使用二维码或复制学生链接。每次发起生成新码，历史记录从顶部菜单切换。学号只支持英文字母、数字、下划线及非首位短横线。CSV 学号加单引号防止表格程序去除前导零。

## GitHub
安装 Git 与 GitHub CLI，运行 bash github.sh，首次网页授权时允许 workflows 权限。自动创建私有 diandao-class 仓库并推送，后续运行推送到 origin/main。每次推送和 PR 均测试构建。
公网部署需 Cloudflare Workers 和名为 diandao 的 D1 数据库。GitHub Actions 仓库变量设置 D1_ID、CLOUDFLARE_ACCOUNT_ID，密钥设置 CLOUDFLARE_API_TOKEN（限目标账户 Workers 部署和 D1 所需权限）。推送 main 后自动部署 diandao-class，使用日志中的 HTTPS 地址。首次请求自动建表。各环境数据独立。

## 使用边界
适合小班试用。学生自报身份，二维码可转发，无法校验实际到场。公开部署允许访客创建自己的课程。正式使用前应接入学校统一认证、访问限制、限流及数据清理策略，取得学生信息处理授权。公网仅用 HTTPS。管理链接泄露可导致名单泄露。
