using System;

namespace EjectorHarness
{
    // Input protocol: <game>/GameData/harness-scenario.json
    // Presence of this file (with enabled=true) in the TEST COPY is what activates the harness.
    [Serializable]
    public class Scenario
    {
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
        // Position as a unit direction in the GAME's planet-local frame.
        // Produced by the offline scenario generator after a probe run; the harness
        // exports everything needed to map these to sim lat/lon in params.json.
        public float dirX;
        public float dirY;
        public float dirZ;
        public int targetOrbitSlot;      // 0 = none
        public bool autoOrbit;
    }
}
