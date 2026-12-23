"""Download WildMe's MiewID-msv3 and convert it to ONNX, which the service can run without PyTorch.

    pip install './service[export,miewid]'
    python tools/export_miewid.py data/miewid.onnx
"""

import sys

import numpy as np
import timm
import torch
from huggingface_hub import hf_hub_download
from safetensors.torch import load_file

REPO = "conservationxlabs/miewid-msv3"


class GeM(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.p = torch.nn.Parameter(torch.ones(1) * 3)

    def forward(self, x):
        return x.clamp(min=1e-6).pow(self.p).mean((-2, -1), keepdim=True).pow(1 / self.p)


class MiewId(torch.nn.Module):
    """The same layers as modeling_miewid.py in the model's repository, without its training code."""

    def __init__(self):
        super().__init__()
        self.backbone = timm.create_model("efficientnetv2_rw_m", pretrained=False, num_classes=0)
        self.backbone.global_pool = GeM()
        self.bn = torch.nn.BatchNorm1d(2152)

    def forward(self, x):
        return self.bn(self.backbone(x).flatten(1))


def main(out: str) -> None:
    model = MiewId()
    missing, unexpected = model.load_state_dict(
        load_file(hf_hub_download(REPO, "model.safetensors")), strict=False
    )
    assert not missing and all(name.startswith("final.") for name in unexpected), (missing, unexpected)
    model.eval()
    example = torch.randn(1, 3, 440, 440)
    torch.onnx.export(model, (example,), out, input_names=["image"], output_names=["embedding"], dynamo=False)

    import onnxruntime

    ours = onnxruntime.InferenceSession(out).run(None, {"image": example.numpy()})[0]
    with torch.inference_mode():
        theirs = model(example).numpy()
    assert np.allclose(ours, theirs, atol=1e-3), "the converted model disagrees with the original"
    print(f"wrote {out}")


if __name__ == "__main__":
    main(sys.argv[1])
