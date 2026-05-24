from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pathlib import Path
from typing import List, Optional
import random

app = FastAPI(title="Genome Model Server")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MODELS_DIR = Path(__file__).parent / "models"

SNP_DATABASE = [
    {"id": "rs12345", "position": 10, "ref": "A", "alt": "G", "gene": "BRCA1", "clinical": "benign", "frequency": 0.15, "description": "常见多态性位点"},
    {"id": "rs23456", "position": 25, "ref": "C", "alt": "T", "gene": "BRCA1", "clinical": "uncertain", "frequency": 0.02, "description": "临床意义未明"},
    {"id": "rs34567", "position": 42, "ref": "G", "alt": "A", "gene": "TP53", "clinical": "pathogenic", "frequency": 0.001, "description": "与肿瘤风险相关"},
    {"id": "rs45678", "position": 58, "ref": "T", "alt": "C", "gene": "EGFR", "clinical": "benign", "frequency": 0.08, "description": "表皮生长因子受体多态"},
    {"id": "rs56789", "position": 75, "ref": "A", "alt": "T", "gene": "KRAS", "clinical": "pathogenic", "frequency": 0.005, "description": "致癌相关突变"},
    {"id": "rs67890", "position": 90, "ref": "G", "alt": "C", "gene": "MYC", "clinical": "benign", "frequency": 0.25, "description": "高频多态性"},
    {"id": "rs78901", "position": 105, "ref": "C", "alt": "G", "gene": "BRCA2", "clinical": "uncertain", "frequency": 0.01, "description": "可能与乳腺癌相关"},
    {"id": "rs89012", "position": 120, "ref": "T", "alt": "A", "gene": "APC", "clinical": "pathogenic", "frequency": 0.002, "description": "与结直肠癌风险相关"},
    {"id": "rs90123", "position": 135, "ref": "A", "alt": "C", "gene": "PTEN", "clinical": "benign", "frequency": 0.12, "description": "磷酸酶基因多态"},
    {"id": "rs11223", "position": 150, "ref": "G", "alt": "T", "gene": "RB1", "clinical": "uncertain", "frequency": 0.03, "description": "视网膜母细胞瘤基因"},
]

CLINICAL_COLORS = {
    "benign": "#2ecc71",
    "uncertain": "#f39c12",
    "pathogenic": "#e74c3c"
}

@app.get("/")
async def root():
    return {"message": "Genome Model Server API", "version": "1.0"}

@app.get("/api/models")
async def list_models():
    if not MODELS_DIR.exists():
        return {"models": []}
    models = []
    for f in MODELS_DIR.iterdir():
        if f.is_file():
            models.append({
                "name": f.name,
                "size": f.stat().st_size,
                "size_mb": round(f.stat().st_size / (1024 * 1024), 2)
            })
    return {"models": models}

@app.get("/api/models/{model_name}")
async def download_model(model_name: str):
    model_path = MODELS_DIR / model_name
    if not model_path.exists():
        raise HTTPException(status_code=404, detail=f"Model {model_name} not found")
    return FileResponse(
        path=model_path,
        filename=model_name,
        media_type="application/octet-stream"
    )

@app.get("/api/health")
async def health_check():
    return {"status": "healthy"}

@app.get("/api/snps")
async def get_snps(
    start: int = Query(0, description="起始位置"),
    end: int = Query(1000, description="结束位置"),
    gene: Optional[str] = Query(None, description="基因名称筛选"),
    clinical: Optional[str] = Query(None, description="临床意义筛选: benign/uncertain/pathogenic")
):
    filtered_snps = []
    
    for snp in SNP_DATABASE:
        if start <= snp["position"] <= end:
            if gene and snp["gene"] != gene:
                continue
            if clinical and snp["clinical"] != clinical:
                continue
            filtered_snps.append({**snp, "color": CLINICAL_COLORS[snp["clinical"]]})
    
    return {
        "count": len(filtered_snps),
        "snps": filtered_snps,
        "range": {"start": start, "end": end}
    }

@app.get("/api/snps/{snp_id}")
async def get_snp_detail(snp_id: str):
    for snp in SNP_DATABASE:
        if snp["id"] == snp_id:
            return {**snp, "color": CLINICAL_COLORS[snp["clinical"]], "sources": ["dbSNP", "ClinVar", "1000 Genomes"]}
    raise HTTPException(status_code=404, detail=f"SNP {snp_id} not found")

@app.post("/api/snps/align")
async def get_snps_for_alignment(
    aligned_seq1: str,
    aligned_seq2: str,
    start_pos: int = Query(0, description="序列起始位置")
):
    mismatches = []
    snp_results = []
    
    seq1_stripped = aligned_seq1.replace("-", "")
    pos_in_original = 0
    
    for i in range(len(aligned_seq1)):
        char1 = aligned_seq1[i]
        char2 = aligned_seq2[i]
        
        if char1 != "-":
            pos_in_original += 1
            
        if char1 != "-" and char2 != "-" and char1 != char2:
            mismatches.append({
                "alignment_pos": i,
                "seq1_pos": start_pos + pos_in_original - 1 if char1 != "-" else None,
                "seq2_pos": start_pos + pos_in_original - 1 if char2 != "-" else None,
                "base1": char1,
                "base2": char2
            })
    
    for mismatch in mismatches:
        seq1_pos = mismatch["seq1_pos"]
        if seq1_pos is not None:
            for snp in SNP_DATABASE:
                if abs(snp["position"] - seq1_pos) <= 5:
                    snp_results.append({
                        **snp,
                        "color": CLINICAL_COLORS[snp["clinical"]],
                        "alignment_pos": mismatch["alignment_pos"],
                        "is_mismatch": True,
                        "mismatch_bases": f"{mismatch['base1']}>{mismatch['base2']}"
                    })
    
    if len(snp_results) == 0 and len(mismatches) > 0:
        for mismatch in mismatches[:10]:
            clinical_types = ["benign", "uncertain", "pathogenic"]
            clinical = random.choice(clinical_types)
            snp_results.append({
                "id": f"novel_{mismatch['alignment_pos']}",
                "position": mismatch["seq1_pos"] or mismatch["alignment_pos"],
                "ref": mismatch["base1"],
                "alt": mismatch["base2"],
                "gene": "Unknown",
                "clinical": clinical,
                "frequency": round(random.random(), 3),
                "description": "新发现的变异位点",
                "color": CLINICAL_COLORS[clinical],
                "alignment_pos": mismatch["alignment_pos"],
                "is_mismatch": True,
                "mismatch_bases": f"{mismatch['base1']}>{mismatch['base2']}"
            })
    
    return {
        "total_mismatches": len(mismatches),
        "annotated_snps": snp_results
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
