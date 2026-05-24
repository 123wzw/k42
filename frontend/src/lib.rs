use wasm_bindgen::prelude::*;
use serde::{Serialize, Deserialize};
use std::cmp::max;

#[derive(Serialize, Deserialize, Debug)]
pub struct AlignmentResult {
    pub score: i32,
    pub aligned_seq1: String,
    pub aligned_seq2: String,
    pub alignment: String,
    pub seq1_start: usize,
    pub seq1_end: usize,
    pub seq2_start: usize,
    pub seq2_end: usize,
    pub identity: f64,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct FastaRecord {
    pub header: String,
    pub sequence: String,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct BatchAlignmentTask {
    pub seq1: String,
    pub seq2: String,
    pub gap_penalty: i32,
    pub match_score: i32,
    pub mismatch_penalty: i32,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct AlignmentProgress {
    pub completed: usize,
    pub total: usize,
    pub current_result: Option<AlignmentResult>,
}

#[wasm_bindgen]
pub fn init_panic_hook() {
    console_error_panic_hook::set_once();
}

#[wasm_bindgen]
pub fn parse_fasta(content: &str) -> JsValue {
    let records = parse_fasta_internal(content);
    serde_wasm_bindgen::to_value(&records).unwrap_or(JsValue::NULL)
}

fn parse_fasta_internal(content: &str) -> Vec<FastaRecord> {
    let mut records = Vec::new();
    let mut current_header = String::new();
    let mut current_sequence = String::new();

    for line in content.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with('>') {
            if !current_header.is_empty() {
                records.push(FastaRecord {
                    header: current_header.clone(),
                    sequence: current_sequence.clone(),
                });
            }
            current_header = line[1..].to_string();
            current_sequence.clear();
        } else {
            current_sequence.push_str(line);
        }
    }

    if !current_header.is_empty() {
        records.push(FastaRecord {
            header: current_header,
            sequence: current_sequence,
        });
    }

    records
}

#[wasm_bindgen]
pub fn needleman_wunsch(
    seq1: &str,
    seq2: &str,
    gap_penalty: i32,
    match_score: i32,
    mismatch_penalty: i32,
) -> JsValue {
    let result = needleman_wunsch_internal(seq1, seq2, gap_penalty, match_score, mismatch_penalty);
    serde_wasm_bindgen::to_value(&result).unwrap_or(JsValue::NULL)
}

fn needleman_wunsch_internal(
    seq1: &str,
    seq2: &str,
    gap_penalty: i32,
    match_score: i32,
    mismatch_penalty: i32,
) -> AlignmentResult {
    let seq1_chars: Vec<char> = seq1.chars().collect();
    let seq2_chars: Vec<char> = seq2.chars().collect();
    let m = seq1_chars.len();
    let n = seq2_chars.len();

    let mut score_matrix = vec![vec![0i32; n + 1]; m + 1];
    let mut traceback = vec![vec![0u8; n + 1]; m + 1];

    for i in 0..=m {
        score_matrix[i][0] = gap_penalty * i as i32;
        traceback[i][0] = 1;
    }
    for j in 0..=n {
        score_matrix[0][j] = gap_penalty * j as i32;
        traceback[0][j] = 2;
    }

    for i in 1..=m {
        for j in 1..=n {
            let match_val = if seq1_chars[i - 1] == seq2_chars[j - 1] {
                match_score
            } else {
                mismatch_penalty
            };

            let diagonal = score_matrix[i - 1][j - 1] + match_val;
            let up = score_matrix[i - 1][j] + gap_penalty;
            let left = score_matrix[i][j - 1] + gap_penalty;

            let max_score = max(diagonal, max(up, left));
            score_matrix[i][j] = max_score;

            if max_score == diagonal {
                traceback[i][j] = 0;
            } else if max_score == up {
                traceback[i][j] = 1;
            } else {
                traceback[i][j] = 2;
            }
        }
    }

    let mut aligned1 = Vec::new();
    let mut aligned2 = Vec::new();
    let mut alignment = Vec::new();
    let mut i = m;
    let mut j = n;

    while i > 0 || j > 0 {
        match traceback[i][j] {
            0 => {
                aligned1.push(seq1_chars[i - 1]);
                aligned2.push(seq2_chars[j - 1]);
                if seq1_chars[i - 1] == seq2_chars[j - 1] {
                    alignment.push('|');
                } else {
                    alignment.push('*');
                }
                i -= 1;
                j -= 1;
            }
            1 => {
                aligned1.push(seq1_chars[i - 1]);
                aligned2.push('-');
                alignment.push(' ');
                i -= 1;
            }
            2 => {
                aligned1.push('-');
                aligned2.push(seq2_chars[j - 1]);
                alignment.push(' ');
                j -= 1;
            }
            _ => break,
        }
    }

    aligned1.reverse();
    aligned2.reverse();
    alignment.reverse();

    let matches: usize = alignment.iter().filter(|&&c| c == '|').count();
    let total = alignment.len();
    let identity = if total > 0 { matches as f64 / total as f64 } else { 0.0 };

    AlignmentResult {
        score: score_matrix[m][n],
        aligned_seq1: aligned1.into_iter().collect(),
        aligned_seq2: aligned2.into_iter().collect(),
        alignment: alignment.into_iter().collect(),
        seq1_start: 0,
        seq1_end: m,
        seq2_start: 0,
        seq2_end: n,
        identity,
    }
}

#[wasm_bindgen]
pub fn batch_alignment(tasks_js: &JsValue) -> JsValue {
    let tasks: Vec<BatchAlignmentTask> = serde_wasm_bindgen::from_value(tasks_js.clone())
        .unwrap_or_default();
    
    let mut results = Vec::new();
    for task in tasks {
        let result = needleman_wunsch_internal(
            &task.seq1,
            &task.seq2,
            task.gap_penalty,
            task.match_score,
            task.mismatch_penalty,
        );
        results.push(result);
    }
    
    serde_wasm_bindgen::to_value(&results).unwrap_or(JsValue::NULL)
}

#[wasm_bindgen]
pub fn get_sequence_info(seq: &str) -> JsValue {
    let info = SequenceInfo {
        length: seq.len(),
        gc_content: calculate_gc_content(seq),
        a_count: seq.chars().filter(|&c| c == 'A' || c == 'a').count(),
        t_count: seq.chars().filter(|&c| c == 'T' || c == 't').count(),
        g_count: seq.chars().filter(|&c| c == 'G' || c == 'g').count(),
        c_count: seq.chars().filter(|&c| c == 'C' || c == 'c').count(),
    };
    serde_wasm_bindgen::to_value(&info).unwrap_or(JsValue::NULL)
}

#[derive(Serialize, Deserialize, Debug)]
struct SequenceInfo {
    length: usize,
    gc_content: f64,
    a_count: usize,
    t_count: usize,
    g_count: usize,
    c_count: usize,
}

fn calculate_gc_content(seq: &str) -> f64 {
    let gc = seq.chars().filter(|&c| c == 'G' || c == 'C' || c == 'g' || c == 'c').count();
    if seq.is_empty() { 0.0 } else { gc as f64 / seq.len() as f64 }
}

#[wasm_bindgen]
pub fn reverse_complement(seq: &str) -> String {
    seq.chars().rev().map(|c| match c {
        'A' => 'T', 'T' => 'A', 'G' => 'C', 'C' => 'G',
        'a' => 't', 't' => 'a', 'g' => 'c', 'c' => 'g',
        _ => c,
    }).collect()
}
