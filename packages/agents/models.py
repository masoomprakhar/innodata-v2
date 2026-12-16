import torch
from torch import nn

from .drone import Action
from .sensors import FAR


class SensorEncoder(nn.Module):
    def __init__(self):
        super().__init__()
        self.visual = nn.Sequential(nn.Conv2d(4, 16, 5, stride=2), nn.ReLU(), nn.Conv2d(16, 32, 3, stride=2), nn.ReLU(),
                                    nn.AdaptiveAvgPool2d((2, 2)), nn.Flatten(), nn.Linear(128, 48), nn.ReLU())
        self.sensor = nn.Sequential(nn.Linear(16, 24), nn.ReLU())
        self.fusion = nn.Sequential(nn.Linear(72, 64), nn.ReLU())

    def forward(self, rgb, depth, sensors):
        if rgb.shape[1] != 3:
            rgb = rgb.permute(0, 3, 1, 2)
        if depth.shape[1] != 1:
            depth = depth.permute(0, 3, 1, 2)
        visual = self.visual(torch.cat([rgb, depth / FAR], dim=1))
        return self.fusion(torch.cat([visual, self.sensor(sensors)], dim=1))


class BehaviourPolicy(nn.Module):
    def __init__(self):
        super().__init__()
        self.encoder = SensorEncoder()
        self.head = nn.Linear(64, len(Action))

    def forward(self, rgb, depth, sensors):
        return self.head(self.encoder(rgb.float() / 255, depth.float(), sensors.float()))

    @torch.inference_mode()
    def predict(self, observation):
        device = next(self.parameters()).device
        inputs = [torch.from_numpy(observation[key].copy()).unsqueeze(0).to(device) for key in ('rgb', 'depth', 'sensors')]
        return int(self(*inputs).argmax(1).item())
