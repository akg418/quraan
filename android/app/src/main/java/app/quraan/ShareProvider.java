package app.quraan;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

// Lends a verse card to the app it is shared with: read-only, from cache/share, and only to an app given the link.
public class ShareProvider extends ContentProvider {
    private static File dir(Context c) { return new File(c.getCacheDir(), "share"); }

    // writes the picture and returns its link; cards from earlier days are cleared on the way
    static Uri put(Context c, byte[] png) throws IOException {
        File d = dir(c);
        d.mkdirs();
        long now = System.currentTimeMillis();
        File[] old = d.listFiles();
        if (old != null) for (File f : old) if (now - f.lastModified() > 86400000L) f.delete();
        File f = new File(d, "quraan-" + now + ".png");
        try (OutputStream o = new FileOutputStream(f)) { o.write(png); }
        return new Uri.Builder().scheme("content").authority(c.getPackageName() + ".share").appendPath(f.getName()).build();
    }

    private File file(Uri u) throws FileNotFoundException {
        String n = u.getLastPathSegment();
        if (n == null || !n.matches("quraan-\\d+\\.png")) throw new FileNotFoundException(String.valueOf(u));
        return new File(dir(getContext()), n);
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri u) { return "image/png"; }

    @Override
    public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("read only");
        return ParcelFileDescriptor.open(file(u), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri u, String[] columns, String where, String[] args, String order) {
        File f;
        try { f = file(u); } catch (FileNotFoundException e) { return null; }
        String[] cols = columns != null ? columns : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++)
            row[i] = OpenableColumns.DISPLAY_NAME.equals(cols[i]) ? f.getName() : OpenableColumns.SIZE.equals(cols[i]) ? (Object) f.length() : null;
        MatrixCursor c = new MatrixCursor(cols, 1);
        c.addRow(row);
        return c;
    }

    @Override public Uri insert(Uri u, ContentValues v) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri u, String w, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String w, String[] a) { return 0; }
}
