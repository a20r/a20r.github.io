"""The hand classifier: 3x3 convolution blocks with batch norm, ReLU and 2x2 max pooling, global average, one linear unit."""
import torch
import torch.nn as nn
import torch.nn.functional as F

CROP = 48


class HandNet(nn.Module):
    def __init__(self, widths=(8, 16, 32, 64, 96), pools=None):
        super().__init__()
        self.widths = tuple(widths)
        # By default every block halves the map except the last, which feeds the global average.
        self.pools = tuple(bool(v) for v in pools) if pools else tuple(i + 1 < len(self.widths) for i in range(len(self.widths)))
        assert len(self.pools) == len(self.widths)
        convs, norms = [], []
        cin = 1
        for c in self.widths:
            convs.append(nn.Conv2d(cin, c, 3, padding=1, bias=False))
            norms.append(nn.BatchNorm2d(c))
            cin = c
        self.convs = nn.ModuleList(convs)
        self.norms = nn.ModuleList(norms)
        self.fc = nn.Linear(cin, 1)

    def pooled(self, i):
        return self.pools[i]

    def forward(self, x):
        for i, (conv, norm) in enumerate(zip(self.convs, self.norms)):
            x = F.relu(norm(conv(x)))
            if self.pooled(i):
                x = F.max_pool2d(x, 2)
        return self.fc(x.mean(dim=(2, 3))).squeeze(1)

    def counts(self):
        """Parameters after folding batch norm, and multiply-adds per crop."""
        params, madds, side, cin = 0, 0, CROP, 1
        for i, c in enumerate(self.widths):
            params += c * cin * 9 + c
            madds += side * side * 9 * cin * c
            if self.pooled(i):
                side //= 2
            cin = c
        return params + cin + 1, madds + cin


def folded(model):
    """Convolution weights and biases with batch norm folded in, then the linear layer."""
    layers = []
    for conv, norm in zip(model.convs, model.norms):
        scale = norm.weight / torch.sqrt(norm.running_var + norm.eps)
        w = conv.weight * scale[:, None, None, None]
        b = norm.bias - norm.running_mean * scale
        layers.append((w.detach().float(), b.detach().float()))
    return layers, model.fc.weight.detach().float().reshape(-1), float(model.fc.bias.detach())
