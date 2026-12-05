import { useState, type DragEvent } from 'react';
import { fromDataTransfer, fromFileList, type FileEntry } from './files.ts';

interface Props {
  onFiles: (entries: FileEntry[]) => void;
  /** smaller, once files are chosen: dropping again replaces them */
  compact: boolean;
}

/** Where files come in: drop a folder or files, or choose them. */
export function DropZone({ onFiles, compact }: Props) {
  const [over, setOver] = useState(false);
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

  return (
    <div
      className={`drop-zone${over ? ' drag-over' : ''}${compact ? ' compact' : ''}`}
      data-testid="drop-zone"
      onDragOver={(event) => {
        if (hasFiles(event)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        if (!hasFiles(event)) {
          return;
        }
        event.preventDefault();
        setOver(false);
        void fromDataTransfer(event.dataTransfer).then((entries) => entries.length > 0 && onFiles(entries));
      }}
    >
      <p className="drop-hint">
        {compact ? 'Drop other files here to search them instead' : 'Drop a folder or files here'}
      </p>
      <div className="drop-buttons">
        <input
          id="choose-folder"
          className="visually-hidden"
          type="file"
          aria-label="Folder to search"
          // the whole folder (recursively); React passes the attribute through as written
          {...{ webkitdirectory: '' }}
          onChange={(event) => {
            const entries = fromFileList(event.target.files);
            event.target.value = '';
            if (entries.length > 0) {
              onFiles(entries);
            }
          }}
        />
        <label htmlFor="choose-folder" className="choose">
          Choose a folder…
        </label>
        <input
          id="choose-files"
          className="visually-hidden"
          type="file"
          multiple
          aria-label="Files to search"
          onChange={(event) => {
            const entries = fromFileList(event.target.files);
            event.target.value = '';
            if (entries.length > 0) {
              onFiles(entries);
            }
          }}
        />
        <label htmlFor="choose-files" className="choose">
          Choose files…
        </label>
      </div>
    </div>
  );
}
