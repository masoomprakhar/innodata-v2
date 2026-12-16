from stable_baselines3.common.torch_layers import BaseFeaturesExtractor

from .models import SensorEncoder


class DroneExtractor(BaseFeaturesExtractor):
    def __init__(self, observation_space):
        super().__init__(observation_space, 64)
        self.encoder = SensorEncoder()

    def forward(self, observations):
        return self.encoder(observations['rgb'], observations['depth'], observations['sensors'])
