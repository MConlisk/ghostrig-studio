import type { BootReport, PostLine } from '../hw/bios';

interface Props {
  report: BootReport;
  selected: string | null;
}

const PAD = 38;

/** The BIOS pads the part name to a fixed column; split there for a narrow screen. */
function columns(line: PostLine): { label: string; value: string } {
  if (line.text.length <= PAD) {
    return { label: '', value: line.text };
  }
  return {
    label: line.text.slice(0, PAD).trimEnd(),
    value: line.text.slice(PAD)
  };
}

/**
 * The monitor during POST.
 *
 * It is not a log viewer: it is the screen the machine shows before any OS
 * exists, so it keeps the BIOS's order, its fixed columns and its verdict. A
 * selected socket lights the lines that belong to it, which is how a part on
 * the board connects to what the firmware said about it.
 */
export function BootScreen({ report, selected }: Props) {
  return (
    <aside className="rail rail-boot">
      <div className="boot-bezel">
        <div className="boot-head">
          <span className="boot-title">GHOSTRIG BIOS</span>
          <span className="boot-sub">
            {report.board} · {(report.clockHz / 1_000_000).toFixed(0)} MHz
          </span>
        </div>

        <div className="boot-screen" role="log" aria-label="power-on self test">
          {report.lines.map((line, index) => {
            const { label, value } = columns(line);
            const active =
              selected !== null &&
              (label.startsWith(selected) || line.text.includes(`${selected} `));

            return (
              <div
                key={`${index}-${line.text}`}
                className={`boot-line boot-${line.level}${active ? ' is-active' : ''}`}
              >
                {label && <span className="boot-label">{label}</span>}
                <span className="boot-value">{value}</span>
              </div>
            );
          })}
          <div className="boot-line boot-cursor">
            <span className="boot-caret" />
          </div>
        </div>

        <div className="boot-foot">
          <span className={report.halted ? 'boot-halt' : 'boot-pass'}>
            {report.halted ? 'POST HALTED' : 'POST OK'}
          </span>
          <span className="boot-foot-meta">
            {report.installed.length} modules · {report.parts.length} parts
          </span>
        </div>
      </div>
    </aside>
  );
}
