package textadventure.web;

import java.util.function.Supplier;

import org.teavm.interop.Async;
import org.teavm.interop.AsyncCallback;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSFunctor;
import org.teavm.jso.JSObject;

/** The links to the web page. */
public class Page {
    /** Describes the game, as JSON, each time it stops for input. */
    public static Supplier<String> state;

    public static String waitForLine() { return read(state.get()); }

    @JSBody(params = "text", script = "window.gameWrite(text);")
    public static native void write(String text);

    @JSBody(script = "window.gameOver();")
    public static native void over();

    @JSBody(params = "message", script = "window.gameCrash(message);")
    public static native void crash(String message);

    @Async
    private static native String read(String state);

    private static void read(String state, AsyncCallback<String> callback) {
        waitFor(state, line -> callback.complete(line));
    }

    @JSFunctor
    interface LineHandler extends JSObject {
        void line(String line);
    }

    @JSBody(params = { "state", "handler" }, script = "window.gameRead(state, handler);")
    private static native void waitFor(String state, LineHandler handler);
}
