using System;
using System.Collections.Generic;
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
        public Dictionary<string, EjectorGroup> ejectorGroups;
        public Dictionary<int, string[]> bindings;

        [System.Runtime.Serialization.OnDeserialized]
        private void CheckBindings(System.Runtime.Serialization.StreamingContext context)
        {
            if (logEveryTicks < 1 || !(durationSeconds > 0) || !(speed > 0))
                throw new JsonSerializationException("Invalid experiment timing");
            if (bindings == null && ejectorGroups == null) return;
            if (bindings == null || ejectorGroups == null || allSolidPlanets || ejectors.Length != 0)
                throw new JsonSerializationException("Use groups and bindings instead of global ejectors");
            foreach (var pair in ejectorGroups)
            {
                if (string.IsNullOrWhiteSpace(pair.Key) || pair.Value?.ejectors == null || pair.Value.ejectors.Length == 0)
                    throw new JsonSerializationException("Empty ejector group: " + pair.Key);
                for (int i = 0; i < pair.Value.ejectors.Length; i++)
                {
                    var spec = pair.Value.ejectors[i];
                    spec.groupId = pair.Key;
                    spec.groupIndex = i;
                }
            }
            foreach (var pair in bindings)
            {
                if (pair.Key < 1 || pair.Value == null || pair.Value.Length == 0)
                    throw new JsonSerializationException("Invalid binding: " + pair.Key);
                var seen = new HashSet<string>();
                foreach (var group in pair.Value)
                    if (!ejectorGroups.ContainsKey(group) || !seen.Add(group))
                        throw new JsonSerializationException("Unknown or repeated group: " + group);
            }
        }

        public Scenario ForPlanet(int id)
        {
            if (bindings == null) return this;
            var copy = (Scenario)MemberwiseClone();
            var specs = new List<EjectorSpec>();
            foreach (var key in bindings[id]) specs.AddRange(ejectorGroups[key].ejectors);
            copy.ejectors = specs.ToArray();
            return copy;
        }

        public CloudSpec[] clouds = new CloudSpec[0];
        public EjectorSpec[] ejectors = new EjectorSpec[0];
    }

    [Serializable]
    public class EjectorGroup
    {
        public EjectorSpec[] ejectors;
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
        [JsonIgnore] public string groupId;
        [JsonIgnore] public int groupIndex;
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
