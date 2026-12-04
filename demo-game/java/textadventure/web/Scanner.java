package textadventure.web;

import java.io.InputStream;

/** Stand-in for java.util.Scanner on System.in: waits for a line typed on the page. */
public class Scanner {
    public Scanner(InputStream in) { }

    public String nextLine() { return Page.waitForLine(); }
}
