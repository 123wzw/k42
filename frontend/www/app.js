class GenomeAlignerApp {
    constructor() {
        this.worker = null;
        this.sequences = [];
        this.selectedSequences = [];
        this.alignmentResult = null;
        this.scale = 1;
        this.offsetX = 0;
        this.offsetY = 0;
        this.isDragging = false;
        this.lastX = 0;
        this.lastY = 0;
        this.taskIdCounter = 0;
        this.taskCallbacks = new Map();
        this.snpData = [];
        this.snpsVisible = true;
        this.activeTooltip = null;
        
        this.init();
    }
    
    init() {
        this.initWorker();
        this.initCanvas();
        this.initEventListeners();
        this.loadSampleData();
    }
    
    initWorker() {
        this.worker = new Worker('worker.js');
        this.worker.onmessage = (e) => this.handleWorkerMessage(e);
    }
    
    sendToWorker(type, data, transferList = null) {
        return new Promise((resolve, reject) => {
            const taskId = ++this.taskIdCounter;
            this.taskCallbacks.set(taskId, { resolve, reject });
            if (transferList) {
                this.worker.postMessage({ type, data, taskId }, transferList);
            } else {
                this.worker.postMessage({ type, data, taskId });
            }
        });
    }
    
    handleWorkerMessage(e) {
        const { type, result, message, taskId, progress } = e.data;
        
        if (type === 'parse_fasta_progress') {
            this.updateLoadingProgress(progress);
            return;
        }
        
        const callback = this.taskCallbacks.get(taskId);
        if (!callback) return;
        
        if (type === 'error') {
            callback.reject(new Error(message));
        } else {
            callback.resolve(result);
        }
        
        this.taskCallbacks.delete(taskId);
    }
    
    initCanvas() {
        this.canvas = document.getElementById('alignmentCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.resizeCanvas();
        window.addEventListener('resize', () => this.resizeCanvas());
    }
    
    resizeCanvas() {
        const container = this.canvas.parentElement;
        this.canvas.width = container.clientWidth;
        this.canvas.height = container.clientHeight;
        this.render();
    }
    
    initEventListeners() {
        document.getElementById('fastaInput').addEventListener('change', (e) => this.handleFileUpload(e));
        document.getElementById('alignBtn').addEventListener('click', () => this.performAlignment());
        document.getElementById('swapBtn').addEventListener('click', () => this.swapSequences());
        
        document.getElementById('zoomInBtn').addEventListener('click', () => this.zoom(1.2));
        document.getElementById('zoomOutBtn').addEventListener('click', () => this.zoom(0.8));
        document.getElementById('resetViewBtn').addEventListener('click', () => this.resetView());
        document.getElementById('exportBtn').addEventListener('click', () => this.exportResults());
        document.getElementById('loadModelsBtn').addEventListener('click', () => this.loadModels());
        document.getElementById('loadSnpsBtn').addEventListener('click', () => this.loadSnpAnnotations());
        document.getElementById('toggleSnpsBtn').addEventListener('click', () => this.toggleSnps());
        
        this.canvas.addEventListener('mousedown', (e) => this.onMouseDown(e));
        this.canvas.addEventListener('mousemove', (e) => this.onMouseMove(e));
        this.canvas.addEventListener('mouseup', () => this.onMouseUp());
        this.canvas.addEventListener('mouseleave', () => this.onMouseUp());
        this.canvas.addEventListener('wheel', (e) => this.onWheel(e));
        this.canvas.addEventListener('click', (e) => this.onCanvasClick(e));
        
        document.getElementById('seq1Input').addEventListener('input', () => this.updateSequenceStats());
        document.getElementById('seq2Input').addEventListener('input', () => this.updateSequenceStats());
        
        const fileLabel = document.querySelector('.file-label');
        fileLabel.addEventListener('dragover', (e) => {
            e.preventDefault();
            fileLabel.style.borderColor = '#00d4ff';
        });
        fileLabel.addEventListener('dragleave', () => {
            fileLabel.style.borderColor = '';
        });
        fileLabel.addEventListener('drop', (e) => {
            e.preventDefault();
            fileLabel.style.borderColor = '';
            if (e.dataTransfer.files.length > 0) {
                this.loadFastaFile(e.dataTransfer.files[0]);
            }
        });
        
        document.addEventListener('click', (e) => {
            if (this.activeTooltip && !e.target.closest('.snp-tooltip')) {
                this.closeSnpTooltip();
            }
        });
    }
    
    loadSampleData() {
        const sampleSeq1 = 'ATGCGATCGATCGTAGCTAGCTAGCTAGATCGATCGTAGCTA';
        const sampleSeq2 = 'ATGCGATCGATGGTAGCTAGCTAGCTAGATCGAGCGTAGCTA';
        document.getElementById('seq1Input').value = sampleSeq1;
        document.getElementById('seq2Input').value = sampleSeq2;
        this.updateSequenceStats();
    }
    
    async handleFileUpload(e) {
        const file = e.target.files[0];
        if (!file) return;
        await this.loadFastaFile(file);
    }
    
    async loadFastaFile(file) {
        const fileSizeMB = (file.size / (1024 * 1024)).toFixed(2);
        this.showLoading(`解析 FASTA 文件 (${fileSizeMB} MB)...`);
        
        try {
            const arrayBuffer = await file.arrayBuffer();
            
            const sequences = await this.sendToWorker(
                'parse_fasta_buffer', 
                { 
                    buffer: arrayBuffer,
                    fileName: file.name,
                    fileSize: file.size
                },
                [arrayBuffer]
            );
            
            this.sequences = sequences;
            this.renderSequenceList();
        } catch (error) {
            console.error('Error parsing FASTA:', error);
            alert('解析 FASTA 文件失败: ' + error.message);
        } finally {
            this.hideLoading();
        }
    }
    
    renderSequenceList() {
        const listEl = document.getElementById('sequenceList');
        listEl.innerHTML = '';
        
        this.sequences.forEach((seq, index) => {
            const item = document.createElement('div');
            item.className = 'sequence-item';
            item.innerHTML = `
                <div class="header">${seq.header}</div>
                <div class="length">长度: ${seq.sequence.length} bp</div>
            `;
            item.addEventListener('click', () => this.selectSequence(index, item));
            listEl.appendChild(item);
        });
    }
    
    selectSequence(index, element) {
        if (this.selectedSequences.includes(index)) {
            this.selectedSequences = this.selectedSequences.filter(i => i !== index);
            element.classList.remove('selected');
        } else {
            if (this.selectedSequences.length >= 2) {
                const firstIndex = this.selectedSequences.shift();
                document.querySelectorAll('.sequence-item')[firstIndex].classList.remove('selected');
            }
            this.selectedSequences.push(index);
            element.classList.add('selected');
        }
        
        if (this.selectedSequences.length >= 1) {
            document.getElementById('seq1Input').value = this.sequences[this.selectedSequences[0]].sequence;
        }
        if (this.selectedSequences.length >= 2) {
            document.getElementById('seq2Input').value = this.sequences[this.selectedSequences[1]].sequence;
        }
        this.updateSequenceStats();
    }
    
    swapSequences() {
        const seq1 = document.getElementById('seq1Input').value;
        const seq2 = document.getElementById('seq2Input').value;
        document.getElementById('seq1Input').value = seq2;
        document.getElementById('seq2Input').value = seq1;
    }
    
    async updateSequenceStats() {
        const seq = document.getElementById('seq1Input').value || document.getElementById('seq2Input').value;
        if (!seq) return;
        
        try {
            const info = await this.sendToWorker('sequence_info', { sequence: seq });
            const statsEl = document.getElementById('seqStats');
            statsEl.innerHTML = `
                <div class="stat-row">
                    <span class="stat-label">长度:</span>
                    <span class="stat-value">${info.length} bp</span>
                </div>
                <div class="stat-row">
                    <span class="stat-label">GC 含量:</span>
                    <span class="stat-value">${(info.gc_content * 100).toFixed(1)}%</span>
                </div>
                <div class="stat-row">
                    <span class="stat-label">A/T/G/C:</span>
                    <span class="stat-value">${info.a_count}/${info.t_count}/${info.g_count}/${info.c_count}</span>
                </div>
            `;
        } catch (error) {
            console.error('Error getting sequence info:', error);
        }
    }
    
    async performAlignment() {
        const seq1 = document.getElementById('seq1Input').value.trim();
        const seq2 = document.getElementById('seq2Input').value.trim();
        
        if (!seq1 || !seq2) {
            alert('请输入两条序列进行比对');
            return;
        }
        
        const gapPenalty = parseInt(document.getElementById('gapPenalty').value);
        const matchScore = parseInt(document.getElementById('matchScore').value);
        const mismatchPenalty = parseInt(document.getElementById('mismatchPenalty').value);
        
        this.showLoading('序列比对中...');
        
        try {
            const result = await this.sendToWorker('needleman_wunsch', {
                seq1,
                seq2,
                gap_penalty: gapPenalty,
                match_score: matchScore,
                mismatch_penalty: mismatchPenalty
            });
            
            this.alignmentResult = result;
            this.snpData = [];
            this.closeSnpTooltip();
            document.getElementById('toggleSnpsBtn').style.display = 'none';
            this.render();
            this.updateResultPanel();
        } catch (error) {
            console.error('Alignment error:', error);
            alert('比对失败: ' + error.message);
        } finally {
            this.hideLoading();
        }
    }
    
    async loadSnpAnnotations() {
        if (!this.alignmentResult) {
            alert('请先进行序列比对');
            return;
        }
        
        this.showLoading('加载 SNP 注释中...');
        
        try {
            const params = new URLSearchParams({
                aligned_seq1: this.alignmentResult.aligned_seq1,
                aligned_seq2: this.alignmentResult.aligned_seq2,
                start_pos: 0
            });
            
            const response = await fetch(`http://localhost:8000/api/snps/align?${params}`, {
                method: 'POST'
            });
            
            if (!response.ok) {
                throw new Error('无法连接到 SNP 服务');
            }
            
            const data = await response.json();
            this.snpData = data.annotated_snps || [];
            this.snpsVisible = true;
            
            document.getElementById('toggleSnpsBtn').style.display = 'inline-block';
            document.getElementById('toggleSnpsBtn').textContent = '👁️ 隐藏 SNP';
            
            this.render();
            alert(`已加载 ${this.snpData.length} 个 SNP 注释`);
        } catch (error) {
            console.error('SNP loading error:', error);
            alert('加载 SNP 注释失败: ' + error.message + '\n请确保后端服务正在运行');
        } finally {
            this.hideLoading();
        }
    }
    
    toggleSnps() {
        this.snpsVisible = !this.snpsVisible;
        document.getElementById('toggleSnpsBtn').textContent = this.snpsVisible ? '👁️ 隐藏 SNP' : '👁️ 显示 SNP';
        this.render();
        
        if (!this.snpsVisible) {
            this.closeSnpTooltip();
        }
    }
    
    updateResultPanel() {
        if (!this.alignmentResult) return;
        
        document.getElementById('resultPanel').style.display = 'block';
        document.getElementById('resultScore').textContent = this.alignmentResult.score;
        document.getElementById('resultIdentity').textContent = (this.alignmentResult.identity * 100).toFixed(1) + '%';
        document.getElementById('resultLength').textContent = this.alignmentResult.aligned_seq1.length + ' bp';
    }
    
    render() {
        const ctx = this.ctx;
        const width = this.canvas.width;
        const height = this.canvas.height;
        
        ctx.fillStyle = '#0d1117';
        ctx.fillRect(0, 0, width, height);
        
        if (!this.alignmentResult) {
            this.renderPlaceholder();
            return;
        }
        
        ctx.save();
        ctx.translate(this.offsetX + width / 2, this.offsetY + height / 2);
        ctx.scale(this.scale, this.scale);
        ctx.translate(-width / 2, -height / 2);
        
        this.renderAlignment();
        
        ctx.restore();
    }
    
    renderPlaceholder() {
        const ctx = this.ctx;
        const width = this.canvas.width;
        const height = this.canvas.height;
        
        ctx.fillStyle = '#30363d';
        ctx.font = '20px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('输入两条 DNA 序列并点击"开始比对"', width / 2, height / 2);
        
        ctx.font = '14px system-ui';
        ctx.fillStyle = '#8b949e';
        ctx.fillText('支持 FASTA 文件上传，使用 Needleman-Wunsch 算法进行全局比对', width / 2, height / 2 + 40);
    }
    
    renderAlignment() {
        const ctx = this.ctx;
        const result = this.alignmentResult;
        
        const seq1 = result.aligned_seq1;
        const seq2 = result.aligned_seq2;
        const alignment = result.alignment;
        
        const cellWidth = 20;
        const cellHeight = 30;
        const fontSize = 14;
        const startX = 50;
        const startY = 80;
        
        for (let i = 0; i < seq1.length; i++) {
            const x = startX + i * cellWidth;
            
            const char1 = seq1[i];
            const char2 = seq2[i];
            const alignChar = alignment[i];
            
            ctx.fillStyle = this.getBaseColor(char1);
            ctx.font = `${fontSize}px monospace`;
            ctx.textAlign = 'center';
            ctx.fillText(char1, x + cellWidth / 2, startY);
            
            if (alignChar === '|') {
                ctx.fillStyle = '#2ecc71';
            } else if (alignChar === '*') {
                ctx.fillStyle = '#e74c3c';
            } else {
                ctx.fillStyle = '#95a5a6';
            }
            ctx.fillText(alignChar, x + cellWidth / 2, startY + cellHeight);
            
            ctx.fillStyle = this.getBaseColor(char2);
            ctx.fillText(char2, x + cellWidth / 2, startY + cellHeight * 2);
        }
        
        if (this.snpsVisible && this.snpData.length > 0) {
            this.renderSnpMarkers(startX, startY, cellWidth, cellHeight);
        }
        
        ctx.fillStyle = '#8b949e';
        ctx.font = '12px system-ui';
        ctx.textAlign = 'left';
        ctx.fillText('序列 1:', 10, startY - 20);
        ctx.fillText('序列 2:', 10, startY + cellHeight * 2);
        
        this.renderOverviewTrack(startX, startY - 50, seq1.length * cellWidth, alignment);
    }
    
    renderSnpMarkers(startX, startY, cellWidth, cellHeight) {
        const ctx = this.ctx;
        
        this.snpData.forEach((snp, index) => {
            const x = startX + snp.alignment_pos * cellWidth;
            const y = startY - 15;
            
            ctx.beginPath();
            ctx.moveTo(x + cellWidth / 2, y);
            ctx.lineTo(x + cellWidth / 2 + 6, y - 10);
            ctx.lineTo(x + cellWidth / 2 - 6, y - 10);
            ctx.closePath();
            ctx.fillStyle = snp.color;
            ctx.fill();
            
            ctx.beginPath();
            ctx.arc(x + cellWidth / 2, y - 14, 6, 0, Math.PI * 2);
            ctx.fillStyle = snp.color;
            ctx.fill();
            
            ctx.fillStyle = '#fff';
            ctx.font = 'bold 8px system-ui';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText((index + 1).toString(), x + cellWidth / 2, y - 14);
        });
    }
    
    renderOverviewTrack(x, y, width, alignment) {
        const ctx = this.ctx;
        const height = 15;
        const segmentWidth = width / alignment.length;
        
        for (let i = 0; i < alignment.length; i++) {
            const char = alignment[i];
            if (char === '|') {
                ctx.fillStyle = 'rgba(46, 204, 113, 0.8)';
            } else if (char === '*') {
                ctx.fillStyle = 'rgba(231, 76, 60, 0.8)';
            } else {
                ctx.fillStyle = 'rgba(149, 165, 166, 0.5)';
            }
            ctx.fillRect(x + i * segmentWidth, y, Math.max(1, segmentWidth), height);
        }
        
        ctx.strokeStyle = '#30363d';
        ctx.strokeRect(x, y, width, height);
        
        ctx.fillStyle = '#8b949e';
        ctx.font = '10px system-ui';
        ctx.textAlign = 'left';
        ctx.fillText('比对概览:', x, y - 5);
    }
    
    getBaseColor(base) {
        switch (base.toUpperCase()) {
            case 'A': return '#3498db';
            case 'T': return '#2ecc71';
            case 'G': return '#e67e22';
            case 'C': return '#9b59b6';
            case '-': return '#95a5a6';
            default: return '#ffffff';
        }
    }
    
    zoom(factor) {
        this.scale *= factor;
        this.scale = Math.max(0.1, Math.min(10, this.scale));
        document.getElementById('zoomLevel').textContent = Math.round(this.scale * 100);
        this.render();
    }
    
    resetView() {
        this.scale = 1;
        this.offsetX = 0;
        this.offsetY = 0;
        document.getElementById('zoomLevel').textContent = '100';
        this.render();
    }
    
    onMouseDown(e) {
        this.isDragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
    }
    
    onMouseMove(e) {
        if (!this.isDragging) return;
        
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        
        this.offsetX += dx;
        this.offsetY += dy;
        
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        
        this.render();
    }
    
    onMouseUp() {
        this.isDragging = false;
    }
    
    onWheel(e) {
        e.preventDefault();
        const delta = e.deltaY > 0 ? 0.9 : 1.1;
        this.zoom(delta);
    }
    
    onCanvasClick(e) {
        if (!this.snpsVisible || this.snpData.length === 0) return;
        
        const rect = this.canvas.getBoundingClientRect();
        const clickX = e.clientX - rect.left;
        const clickY = e.clientY - rect.top;
        
        const transformedPoint = this.transformScreenToCanvas(clickX, clickY);
        
        const clickedSnp = this.getSnpAtPosition(transformedPoint.x, transformedPoint.y);
        
        if (clickedSnp) {
            this.showSnpTooltip(clickedSnp, clickX, clickY);
        }
    }
    
    transformScreenToCanvas(screenX, screenY) {
        const width = this.canvas.width;
        const height = this.canvas.height;
        
        const centerX = width / 2;
        const centerY = height / 2;
        
        const x = (screenX - centerX - this.offsetX) / this.scale + centerX;
        const y = (screenY - centerY - this.offsetY) / this.scale + centerY;
        
        return { x, y };
    }
    
    getSnpAtPosition(x, y) {
        const cellWidth = 20;
        const startX = 50;
        const startY = 80;
        
        for (const snp of this.snpData) {
            const markerX = startX + snp.alignment_pos * cellWidth + cellWidth / 2;
            const markerY = startY - 14;
            
            const distance = Math.sqrt(Math.pow(x - markerX, 2) + Math.pow(y - markerY, 2));
            
            if (distance < 15) {
                return snp;
            }
        }
        
        return null;
    }
    
    showSnpTooltip(snp, screenX, screenY) {
        this.closeSnpTooltip();
        
        const tooltip = document.createElement('div');
        tooltip.className = 'snp-tooltip';
        tooltip.id = 'snp-tooltip';
        
        const clinicalLabel = {
            'benign': '良性',
            'uncertain': '意义未明',
            'pathogenic': '致病性'
        }[snp.clinical] || snp.clinical;
        
        tooltip.innerHTML = `
            <div class="snp-tooltip-header">
                <span class="snp-tooltip-title">${snp.id}</span>
                <button class="snp-tooltip-close" onclick="event.stopPropagation();">×</button>
            </div>
            <span class="snp-badge ${snp.clinical}">${clinicalLabel}</span>
            <div class="snp-detail-row">
                <span class="snp-detail-label">基因:</span>
                <span class="snp-detail-value">${snp.gene}</span>
            </div>
            <div class="snp-detail-row">
                <span class="snp-detail-label">位置:</span>
                <span class="snp-detail-value">${snp.position}</span>
            </div>
            <div class="snp-detail-row">
                <span class="snp-detail-label">变异:</span>
                <span class="snp-detail-value">${snp.ref} → ${snp.alt}</span>
            </div>
            <div class="snp-detail-row">
                <span class="snp-detail-label">等位基因频率:</span>
                <span class="snp-detail-value">${(snp.frequency * 100).toFixed(2)}%</span>
            </div>
            ${snp.mismatch_bases ? `
            <div class="snp-detail-row">
                <span class="snp-detail-label">比对差异:</span>
                <span class="snp-detail-value">${snp.mismatch_bases}</span>
            </div>
            ` : ''}
            <div class="snp-description">
                ${snp.description}
            </div>
        `;
        
        document.querySelector('.canvas-container').appendChild(tooltip);
        
        const tooltipRect = tooltip.getBoundingClientRect();
        const containerRect = document.querySelector('.canvas-container').getBoundingClientRect();
        
        let left = screenX + 15;
        let top = screenY - 30;
        
        if (left + tooltipRect.width > containerRect.width) {
            left = screenX - tooltipRect.width - 15;
        }
        if (top + tooltipRect.height > containerRect.height) {
            top = containerRect.height - tooltipRect.height - 10;
        }
        if (top < 10) top = 10;
        
        tooltip.style.left = left + 'px';
        tooltip.style.top = top + 'px';
        
        tooltip.querySelector('.snp-tooltip-close').addEventListener('click', () => {
            this.closeSnpTooltip();
        });
        
        this.activeTooltip = tooltip;
    }
    
    closeSnpTooltip() {
        if (this.activeTooltip) {
            this.activeTooltip.remove();
            this.activeTooltip = null;
        }
    }
    
    exportResults() {
        if (!this.alignmentResult) {
            alert('没有可导出的结果');
            return;
        }
        
        const result = this.alignmentResult;
        const content = `
Needleman-Wunsch 全局比对结果
==============================
得分: ${result.score}
一致性: ${(result.identity * 100).toFixed(2)}%
比对长度: ${result.aligned_seq1.length} bp

序列 1: ${result.aligned_seq1}
        ${result.alignment}
序列 2: ${result.aligned_seq2}
        `.trim();
        
        const blob = new Blob([content], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'alignment_result.txt';
        a.click();
        URL.revokeObjectURL(url);
    }
    
    async loadModels() {
        this.showLoading('加载模型列表...');
        try {
            const response = await fetch('http://localhost:8000/api/models');
            const data = await response.json();
            this.renderModelList(data.models);
        } catch (error) {
            console.error('Error loading models:', error);
            alert('无法连接到服务器，请确保后端服务正在运行');
        } finally {
            this.hideLoading();
        }
    }
    
    renderModelList(models) {
        const listEl = document.getElementById('modelList');
        
        if (models.length === 0) {
            listEl.innerHTML = '<div style="padding: 1rem; text-align: center; color: #888; font-size: 0.8rem;">暂无模型文件</div>';
            return;
        }
        
        listEl.innerHTML = '';
        models.forEach(model => {
            const item = document.createElement('div');
            item.className = 'model-item';
            item.innerHTML = `
                <div>
                    <div class="model-name">${model.name}</div>
                    <div class="model-size">${model.size_mb} MB</div>
                </div>
                <button class="download-btn" data-name="${model.name}">下载</button>
            `;
            item.querySelector('.download-btn').addEventListener('click', () => this.downloadModel(model.name));
            listEl.appendChild(item);
        });
    }
    
    async downloadModel(modelName) {
        try {
            const response = await fetch(`http://localhost:8000/api/models/${modelName}`);
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = modelName;
            a.click();
            URL.revokeObjectURL(url);
        } catch (error) {
            console.error('Error downloading model:', error);
            alert('下载失败: ' + error.message);
        }
    }
    
    showLoading(text = '处理中...') {
        document.getElementById('loadingText').textContent = text;
        document.getElementById('loadingProgress').style.display = 'none';
        document.getElementById('loading').classList.add('show');
    }
    
    updateLoadingProgress(progress) {
        const progressEl = document.getElementById('loadingProgress');
        const progressBar = document.getElementById('loadingProgressBar');
        const progressText = document.getElementById('loadingProgressText');
        
        progressEl.style.display = 'block';
        progressBar.style.width = `${progress}%`;
        progressText.textContent = `${progress.toFixed(0)}%`;
    }
    
    hideLoading() {
        document.getElementById('loading').classList.remove('show');
    }
}

window.addEventListener('DOMContentLoaded', () => {
    new GenomeAlignerApp();
});
