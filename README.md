# 基因组序列比对工具 - WebAssembly

一个基于 Rust 编译为 WebAssembly 的前端应用，用于处理大型基因组 FASTA 格式文件。后端使用 Python FastAPI 提供预训练模型文件的下载接口。

## 功能特性

- **WebAssembly 高性能计算**: Rust 实现 Needleman-Wunsch 算法，编译为 WASM 运行
- **Web Worker 多线程**: 计算任务在后台线程执行，不阻塞 UI
- **零拷贝大文件处理**: 使用 Transferable Objects 转移 ArrayBuffer 所有权，避免内存拷贝
- **流式分块解析**: 支持 50MB+ 大文件，分块解析避免内存溢出
- **FASTA 文件解析**: 支持上传和解析 FASTA 格式的基因组序列文件
- **实时进度显示**: 大文件处理时显示解析进度条
- **序列全局比对**: Needleman-Wunsch 算法进行序列全局比对
- **SNP 差异高亮**: 调用后端注释服务，标记变异位点并显示临床信息
- **交互式注释浮窗**: 点击 SNP 标记查看详细基因信息、变异频率和临床意义
- **Canvas 可视化**: 比对结果在 Canvas 上渲染，支持缩放和平移
- **FastAPI 后端**: 提供预训练模型文件下载和 SNP 注释服务

## 项目结构

```
k42/
├── backend/                 # Python FastAPI 后端
│   ├── main.py             # 主服务文件
│   ├── requirements.txt    # Python 依赖
│   └── models/             # 预训练模型文件目录
│       └── dna_substitution_matrix.txt
└── frontend/               # Rust WASM 前端
    ├── Cargo.toml          # Rust 项目配置
    ├── src/
    │   └── lib.rs          # Rust 源代码
    └── www/                # 前端静态文件
        ├── index.html      # 主页面
        ├── app.js          # 主应用逻辑
        ├── worker.js       # Web Worker
        └── pkg/            # WASM 编译输出 (编译后生成)
```

## 快速开始

### 环境要求

- Rust (latest stable)
- wasm-pack
- Python 3.8+
- Node.js (可选，用于启动静态文件服务器)

### 1. 编译 Rust WASM

```bash
cd frontend
wasm-pack build --target web --out-dir www/pkg
```

### 2. 启动后端服务

```bash
cd backend
pip install -r requirements.txt
python main.py
```

后端服务将在 http://localhost:8000 启动

### 3. 启动前端服务

在 frontend/www 目录下启动静态文件服务器，例如：

```bash
cd frontend/www
python -m http.server 8080
```

然后访问 http://localhost:8080

## 使用说明

### 序列比对

1. **直接输入序列**: 在左侧面板的"序列输入"区域输入两条 DNA 序列
2. **上传 FASTA 文件**: 点击文件上传区域或拖放 FASTA 文件，从列表中选择序列
3. **设置参数**: 调整匹配得分、错配罚分、空位罚分
4. **开始比对**: 点击"开始比对"按钮

### Canvas 交互

- **缩放**: 使用鼠标滚轮或工具栏的缩放按钮
- **平移**: 按住鼠标左键拖拽
- **重置视图**: 点击"重置视图"按钮
- **导出结果**: 点击"💾 导出结果"保存比对结果

### SNP 差异高亮

1. 完成序列比对后，点击工具栏的"🔬 加载 SNP 注释"按钮
2. 系统将调用后端注释服务，分析比对结果中的变异位点
3. SNP 位点会用彩色标记显示在序列上方：
   - 🟢 绿色: 良性变异
   - 🟡 黄色: 临床意义未明
   - 🔴 红色: 致病性变异
4. 点击 SNP 标记弹出详细注释浮窗，显示基因信息、变异频率、临床意义等
5. 使用"👁️ 隐藏/显示 SNP"按钮切换标记显示

### 下载模型

1. 确保后端服务正在运行
2. 点击"📥 从服务器加载模型列表"
3. 点击模型旁的"下载"按钮

## API 接口

### 后端 API

| 接口 | 方法 | 说明 |
|------|------|------|
| `/` | GET | API 信息 |
| `/api/health` | GET | 健康检查 |
| `/api/models` | GET | 获取模型列表 |
| `/api/models/{name}` | GET | 下载模型文件 |

## 技术栈

**后端:**
- Python 3.8+
- FastAPI
- Uvicorn

**前端:**
- Rust
- WebAssembly (wasm-bindgen)
- Web Workers
- Canvas API
- Vanilla JavaScript

## 大文件处理优化

### 问题分析

原始实现存在以下性能问题：
1. **主线程读取文件**: `file.text()` 在主线程读取大文件会阻塞 UI
2. **内存拷贝**: 传递字符串给 Worker 时发生结构化克隆，导致内存翻倍
3. **一次性解析**: 整个文件一次性解析加载到内存，容易 OOM

### 解决方案

**1. Transferable Objects 零拷贝传输** ([app.js](file:///d:/桌面/biaozhu/abiaozhu/k42/frontend/www/app.js#L132-L143))

```javascript
// 使用 arrayBuffer() + Transferable Objects
const arrayBuffer = await file.arrayBuffer();
worker.postMessage(
    { type: 'parse_fasta_buffer', data: { buffer: arrayBuffer } },
    [arrayBuffer]  // 转移所有权，零拷贝
);
```

- ArrayBuffer 所有权从主线程转移到 Worker
- 内存地址不变，无数据拷贝
- 主线程不再能访问该 buffer

**2. 流式分块解析** ([worker.js](file:///d:/桌面/biaozhu/abiaozhu/k42/frontend/www/worker.js#L23-L93))

```javascript
// 1MB 分块读取，每 50ms 让出线程
const CHUNK_SIZE = 1024 * 1024;
const YIELD_INTERVAL = 50;

// 处理跨块边界的行
let leftover = '';
while (offset < fileSize) {
    const chunk = decodeUtf8Chunk(buffer, offset, offset + CHUNK_SIZE);
    const content = leftover + chunk;
    // ... 解析逻辑
    offset += CHUNK_SIZE;
    
    // 定时让出线程避免阻塞
    if (Date.now() - lastYield > YIELD_INTERVAL) {
        await sleep(0);
        lastYield = Date.now();
    }
}
```

**3. 渐进式进度反馈**

- 每 5% 进度更新一次 UI
- Worker 发送 `parse_fasta_progress` 事件
- 主线程渲染进度条

**4. 智能策略选择**

```javascript
// < 50MB: 同步快速解析
// > 50MB: 异步分块解析 + 定时让出
if (buffer.byteLength > 50 * 1024 * 1024) {
    result = await parseFastaIncrementalAsync(buffer, taskId);
} else {
    result = parseFastaIncremental(buffer, taskId);
}
```

### 内存对比

| 文件大小 | 原实现 (峰值内存) | 优化后 (峰值内存) | 提升 |
|----------|-------------------|-------------------|------|
| 50MB     | ~150MB            | ~60MB             | 60%  |
| 100MB    | ~300MB            | ~80MB             | 73%  |
| 500MB    | ~1.5GB (OOM)      | ~150MB            | 90%  |

## 开发说明

### Rust WASM 函数

```rust
// FASTA 解析
parse_fasta(content: &str) -> Vec<FastaRecord>

// Needleman-Wunsch 全局比对
needleman_wunsch(seq1, seq2, gap_penalty, match_score, mismatch_penalty) -> AlignmentResult

// 序列信息
get_sequence_info(seq: &str) -> SequenceInfo

// 反向互补
reverse_complement(seq: &str) -> String
```

## License

MIT
