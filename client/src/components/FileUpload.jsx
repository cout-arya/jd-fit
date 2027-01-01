import { useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { Upload, CheckCircle, AlertCircle, Loader2 } from 'lucide-react';
import clsx from 'clsx';
import { getErrorMessage } from '../utils/apiClient';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB — matches the server limit

const REJECTION_MESSAGES = {
    'file-too-large': 'File is too large (max 5 MB)',
    'file-invalid-type': 'Only PDF and DOCX files are supported',
    'too-many-files': 'Please drop one file at a time',
};

const FileUpload = ({ onUpload, label, acceptedFile }) => {
    const [error, setError] = useState(null);
    const [uploading, setUploading] = useState(false);

    const handleFile = async ([file]) => {
        setError(null);
        setUploading(true);
        try {
            await onUpload(file);
        } catch (err) {
            console.error('Upload failed:', err);
            setError(getErrorMessage(err, 'Upload failed. Please try again.'));
        } finally {
            setUploading(false);
        }
    };

    const { getRootProps, getInputProps, isDragActive } = useDropzone({
        onDropAccepted: handleFile,
        onDropRejected: ([rejection]) =>
            setError(REJECTION_MESSAGES[rejection.errors[0].code] || 'This file cannot be used'),
        accept: {
            'application/pdf': ['.pdf'],
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx']
        },
        multiple: false,
        maxSize: MAX_FILE_SIZE,
        disabled: uploading
    });

    return (
        <div
            {...getRootProps()}
            className={clsx(
                "group border-[3px] border-zinc-900 rounded-2xl p-8 text-center transition-all duration-300",
                uploading ? "cursor-wait" : "cursor-pointer",
                isDragActive ? "shadow-[6px_6px_0px_#18181b] -translate-y-1" : "shadow-[4px_4px_0px_#18181b] hover:shadow-[6px_6px_0px_#18181b] hover:-translate-y-1 hover:-translate-x-0.5",
                acceptedFile ? "bg-lime-400" : isDragActive ? "bg-lime-50" : "bg-white"
            )}
        >
            <input {...getInputProps({ 'aria-label': label })} />
            <div className="flex flex-col items-center gap-3">
                <div className={clsx(
                    "w-14 h-14 rounded-xl border-2 border-zinc-900 shadow-[2px_2px_0px_#18181b] flex items-center justify-center transition-colors",
                    acceptedFile ? "bg-white" : "bg-zinc-100 group-hover:bg-lime-400"
                )}>
                    {uploading ? (
                        <Loader2 className="w-7 h-7 text-zinc-900 animate-spin" strokeWidth={2.5} />
                    ) : acceptedFile ? (
                        <CheckCircle className="w-8 h-8 text-lime-600" strokeWidth={3} />
                    ) : (
                        <Upload className="w-7 h-7 text-zinc-900" strokeWidth={2.5} />
                    )}
                </div>
                <h3 className="font-black text-zinc-900 text-lg uppercase tracking-tight">{label}</h3>
                <p className="text-sm font-bold text-zinc-600 px-4 max-w-full break-words">
                    {uploading ? "Uploading..." : acceptedFile ? acceptedFile.name : "Drag & drop or click to browse"}
                </p>
                {error && (
                    <p role="alert" className="text-rose-600 text-sm flex items-center gap-1 font-bold mt-2">
                        <AlertCircle size={16} strokeWidth={3} className="shrink-0" /> {error}
                    </p>
                )}
            </div>
        </div>
    );
};

export default FileUpload;
