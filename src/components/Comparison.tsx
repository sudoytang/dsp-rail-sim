import { useState } from "react";
import { formatDuration, formatPercent } from "../format";
import { downloadConfig } from "../simulation/io";
import { runMetrics } from "../simulation/reports";
import { useAppStore } from "../state/store";
import { Modal } from "./Modal";

export function Comparison({ onClose }: { onClose: () => void }) {
  const jobs = useAppStore(s => s.calcJobs);
  const reports = useAppStore(s => s.reports);
  const rows = jobs.flatMap(job => {
    const latest = reports[job.id];
    if (!latest) return [];
    return [latest, ...(latest.history ?? [])].map((report, index) => ({
      key: job.id + "-" + index, job, report, metrics: runMetrics(report),
    }));
  });
  const [baseline, setBaseline] = useState(rows[0]?.key);
  const base = rows.find(r => r.key === baseline) ?? rows[0];
  return <Modal title="Compare runs" eyebrow="CALC HISTORY" wide onClose={onClose}>
    <div className="comparison">
      <p>Select a reference run to compare average machine availability. Each calculation keeps its last four completed runs on this device.</p>
      <div className="compare-scroll">
        <table>
          <thead><tr><th>Reference / run</th><th>Average availability</th><th>Δ pp</th><th>System coverage</th><th>Longest idle</th><th>Sails/min</th><th>Inputs</th></tr></thead>
          <tbody>{rows.map(({ key, job, report, metrics }) => {
            const diff = (report.aggregateRatio - base.report.aggregateRatio) * 100;
            return <tr key={key} className={key === base.key ? "reference" : ""}>
              <td><label><input type="radio" name="reference" checked={key === base.key} onChange={() => setBaseline(key)}/> {job.name}</label>
                <small>{report.completedAt ? new Date(report.completedAt).toLocaleString() : "Earlier run"}</small>
                <small>{report.launchers.length} {report.launchers.length === 1 ? "machine" : "machines"} · {formatDuration(report.startSeconds)} – {formatDuration(report.endSeconds)}</small>
              </td>
              <td>{formatPercent(report.aggregateRatio)}</td>
              <td>{key === base.key ? "—" : (diff > 0 ? "+" : "") + diff.toFixed(2)}</td>
              <td>{formatPercent(report.systemCoverageRatio)}</td>
              <td>{formatDuration(metrics.idle)}</td>
              <td>{metrics.rate === null ? "—" : metrics.rate.toFixed(2)}</td>
              <td>{report.world && <button className="button secondary" onClick={() => downloadConfig(report.world!, "AU")}>Export</button>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p>Δ pp measures percentage points from the reference. Idle measures the longest interval when no selected machine was available. Sails/min is fleet output under full power with standard sails. Different observation windows or fleet sizes can change the ranking.</p>
    </div>
  </Modal>;
}
