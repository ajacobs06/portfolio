package textadventure.web.file;

import java.io.*;
import java.util.ArrayList;

/** Stand-in for java.util.Scanner on a file. Kept apart so file reading never counts as waiting. */
public class Scanner {
    private final ArrayList<String> lines;
    private int next = 0;

    public Scanner(File file) throws FileNotFoundException {
        lines = new ArrayList<String>();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(file), "UTF-8"))) {
            String l;
            while ((l = r.readLine()) != null) lines.add(l);
        } catch (FileNotFoundException e) { throw e; }
        catch (IOException e) { throw new RuntimeException(e); }
    }

    public boolean hasNextLine() { return next < lines.size(); }

    public String nextLine() { return lines.get(next++); }
}
