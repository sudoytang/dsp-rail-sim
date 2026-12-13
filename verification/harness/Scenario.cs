using System;
using Newtonsoft.Json;

namespace EjectorHarness
{
    // Input protocol: <game>/GameData/harness-scenario.json
    // Presence of this file (with enabled=true) in the TEST COPY is what activates the harness.
    [Serializable]
    public class Scenario
    {
        public int galaxySeed = 12345678;
        public int starCount = 64;
        public bool allSolidPlanets = false;
        public bool enabled = true;
        public float speed = 10f;                  // game speed multiplier (target UPS = 60 * speed)
        public double durationSeconds = 3600;      // game-time duration
        public int logEveryTicks = 6;              // timeline sampling: every N logic ticks (6 = 0.1s)
        public bool quitWhenDone = true;
        public CloudSpec[] clouds = new CloudSpec[0];
        public EjectorSpec[] ejectors = new EjectorSpec[0];
    }

    [Serializable]
    public class CloudSpec
    {
        public int slot;                 // 1..20
        public double radiusM;           // sim meters == game units (40000 per AU)
        public double inclinationDeg;    // sim frame
        public double ascendingNodeDeg;  // sim frame
    }

    [Serializable]
    public class EjectorSpec
    {
        // DSP globe coordinates, positive north and east.
        [JsonRequired] public float latitudeDeg;
        [JsonRequired] public float longitudeDeg;

        [System.Runtime.Serialization.OnDeserialized]
        private void Validate(System.Runtime.Serialization.StreamingContext context)
        {
            if (!(latitudeDeg >= -90 && latitudeDeg <= 90 && longitudeDeg >= -180 && longitudeDeg <= 180))
                throw new JsonSerializationException("Expected latitudeDeg in [-90,90] and longitudeDeg in [-180,180]");
        }
        public int targetOrbitSlot;      // 0 = none
        public bool autoOrbit;
    }
}
