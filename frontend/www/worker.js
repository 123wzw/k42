importScripts('./pkg/genome_aligner.js');

let wasmInitialized = false;

async function initWasm() {
    if (!wasmInitialized) {
        await wasm_bindgen('./pkg/genome_aligner_bg.wasm');
        wasm_bindgen.init_panic_hook();
        wasmInitialized = true;
    }
}

function decodeUtf8Chunk(buffer, start, end) {
    const slice = buffer.slice(start, end);
    const decoder = new TextDecoder('utf-8');
    return decoder.decode(slice);
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function parseFastaIncrementalAsync(buffer, taskId) {
    const CHUNK_SIZE = 1024 * 1024;
    const YIELD_INTERVAL = 50;
    const fileSize = buffer.byteLength;
    let offset = 0;
    let leftover = '';
    let records = [];
    let currentHeader = null;
    let currentSequence = [];
    let lastProgress = 0;
    let lastYield = Date.now();

    while (offset < fileSize) {
        const chunkEnd = Math.min(offset + CHUNK_SIZE, fileSize);
        const chunk = decodeUtf8Chunk(buffer, offset, chunkEnd);
        const content = leftover + chunk;
        leftover = '';

        const lines = content.split(/\r?\n/);
        
        if (offset + CHUNK_SIZE < fileSize && !content.endsWith('\n')) {
            leftover = lines.pop() || '';
        }

        for (const line of lines) {
            const trimmedLine = line.trim();
            if (!trimmedLine) continue;

            if (trimmedLine.startsWith('>')) {
                if (currentHeader !== null) {
                    records.push({
                        header: currentHeader,
                        sequence: currentSequence.join('')
                    });
                }
                currentHeader = trimmedLine.slice(1);
                currentSequence = [];
            } else {
                if (currentHeader !== null) {
                    currentSequence.push(trimmedLine);
                }
            }
        }

        offset = chunkEnd;

        const progress = Math.min(100, (offset / fileSize) * 100);
        if (progress - lastProgress >= 5) {
            self.postMessage({
                type: 'parse_fasta_progress',
                progress,
                taskId
            });
            lastProgress = progress;
        }

        if (Date.now() - lastYield > YIELD_INTERVAL) {
            await sleep(0);
            lastYield = Date.now();
        }
    }

    if (currentHeader !== null) {
        records.push({
            header: currentHeader,
            sequence: currentSequence.join('')
        });
    }

    return records;
}

function parseFastaIncremental(buffer, taskId) {
    const CHUNK_SIZE = 1024 * 1024;
    const fileSize = buffer.byteLength;
    let offset = 0;
    let leftover = '';
    let records = [];
    let currentHeader = null;
    let currentSequence = [];
    let lastProgress = 0;

    while (offset < fileSize) {
        const chunkEnd = Math.min(offset + CHUNK_SIZE, fileSize);
        const chunk = decodeUtf8Chunk(buffer, offset, chunkEnd);
        const content = leftover + chunk;
        leftover = '';

        const lines = content.split(/\r?\n/);
        
        if (offset + CHUNK_SIZE < fileSize && !content.endsWith('\n')) {
            leftover = lines.pop() || '';
        }

        for (const line of lines) {
            const trimmedLine = line.trim();
            if (!trimmedLine) continue;

            if (trimmedLine.startsWith('>')) {
                if (currentHeader !== null) {
                    records.push({
                        header: currentHeader,
                        sequence: currentSequence.join('')
                    });
                }
                currentHeader = trimmedLine.slice(1);
                currentSequence = [];
            } else {
                if (currentHeader !== null) {
                    currentSequence.push(trimmedLine);
                }
            }
        }

        offset = chunkEnd;

        const progress = Math.min(100, (offset / fileSize) * 100);
        if (progress - lastProgress >= 5) {
            self.postMessage({
                type: 'parse_fasta_progress',
                progress,
                taskId
            });
            lastProgress = progress;
        }
    }

    if (currentHeader !== null) {
        records.push({
            header: currentHeader,
            sequence: currentSequence.join('')
        });
    }

    return records;
}

self.onmessage = async function(e) {
    const { type, data, taskId } = e.data;

    try {
        await initWasm();

        let result;

        switch (type) {
            case 'parse_fasta':
                result = wasm_bindgen.parse_fasta(data.content);
                self.postMessage({ type: 'parse_fasta_result', result, taskId });
                break;

            case 'parse_fasta_buffer':
                const buffer = data.buffer;
                if (buffer.byteLength > 50 * 1024 * 1024) {
                    result = await parseFastaIncrementalAsync(buffer, taskId);
                } else {
                    result = parseFastaIncremental(buffer, taskId);
                }
                self.postMessage({ type: 'parse_fasta_result', result, taskId });
                break;

            case 'needleman_wunsch':
                result = wasm_bindgen.needleman_wunsch(
                    data.seq1,
                    data.seq2,
                    data.gap_penalty,
                    data.match_score,
                    data.mismatch_penalty
                );
                self.postMessage({ type: 'alignment_result', result, taskId });
                break;

            case 'batch_alignment':
                result = wasm_bindgen.batch_alignment(data.tasks);
                self.postMessage({ type: 'batch_result', result, taskId });
                break;

            case 'sequence_info':
                result = wasm_bindgen.get_sequence_info(data.sequence);
                self.postMessage({ type: 'sequence_info_result', result, taskId });
                break;

            case 'reverse_complement':
                result = wasm_bindgen.reverse_complement(data.sequence);
                self.postMessage({ type: 'reverse_complement_result', result, taskId });
                break;

            default:
                self.postMessage({ type: 'error', message: 'Unknown task type', taskId });
        }
    } catch (error) {
        self.postMessage({ type: 'error', message: error.message, taskId });
    }
};
